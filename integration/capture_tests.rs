#[cfg(test)]
mod hb_capture_tests {
    use super::*;

    #[test]
    fn recent_rhythm_keeps_bar_phase_across_the_capture_tick_wrap() {
        let mut engine = Engine::new(48000, 12000);
        engine.play();
        let first = u64::from(u32::MAX) - 8;
        engine.master_tick = first;
        engine.live_note_on(1, 60, 110);
        engine.master_tick += 20;
        engine.live_note_off(1, 60);

        let (length, attacks) = engine.capture_rhythm(1).unwrap();
        let phase = (first % u64::from(TICKS_PER_BAR)) as u32;
        assert_eq!(length, TICKS_PER_BAR);
        assert_eq!(attacks.get(&phase), Some(&(20, 110)));
    }

    #[test]
    fn recent_rhythm_uses_fractional_tempo_and_refuses_ambiguous_releases() {
        let mut engine = Engine::new(48000, 12375);
        engine.live_note_on(1, 60, 100);
        engine.frame_now += 96000;
        engine.live_note_off(1, 60);
        let (length, attacks) = engine.capture_rhythm(1).unwrap();
        assert_eq!(length, 2 * TICKS_PER_BAR);
        assert_eq!(attacks.get(&0), Some(&(396, 100)));

        engine.capture_clear();
        engine.live_note_on(1, 60, 100);
        engine.live_note_on(1, 60, 70);
        engine.live_note_off(1, 60);
        assert_eq!(engine.capture_rhythm(1), Err("Overlapping repeat"));
    }

    fn play_phrase(engine: &mut Engine, running: bool, rendered: bool) {
        if running { engine.play(); }
        let mut output = Vec::new();
        for _ in 0..8 {
            for pitch in [60, 64, 67] {
                if rendered { engine.live_rendered_note_on(0, pitch, 100); }
                else { engine.live_note_on(0, pitch, 100); }
            }
            engine.advance_block(5512, &mut output);
            for pitch in [60, 64, 67] { engine.live_note_off(0, pitch); }
            engine.advance_block(5513, &mut output);
        }
    }

    fn assert_rendered_take(engine: &Engine) {
        let notes = &engine.tracks[0].active().notes;
        assert_eq!(notes.len(), 24);
        assert!(notes.iter().all(|note| note.rendered),
            "Capture must not send generated voices back through chord/arp generation");
        assert!(notes.iter().all(|note| note.input_key.is_none() && note.actions.is_none()));
        assert!(notes.iter().all(|note| note.gate > 1 && note.vel == 100));
        assert_eq!(notes.iter().map(|note| note.pitch).collect::<Vec<_>>(),
            [60, 64, 67].repeat(8));
    }

    #[test]
    fn recent_motif_preserves_attack_groups_rests_and_release_without_consuming() {
        for running in [false, true] {
            let mut engine = Engine::new(48000, 12000);
            engine.link_enabled = false;
            if running { engine.play(); }
            let mut output = Vec::new();
            engine.live_note_on(0, 60, 100);
            engine.live_rendered_note_on(0, 63, 80);
            engine.live_note_on(1, 56, 70);
            assert_eq!(engine.capture_motif(0), Err("Release notes first"));
            engine.advance_block(6000, &mut output);
            engine.live_note_off(0, 60);
            engine.live_note_off(0, 63);
            engine.advance_block(6000, &mut output);
            engine.live_note_on(0, 67, 96);
            engine.advance_block(12000, &mut output);
            engine.live_note_off(0, 67);
            assert_eq!(engine.capture_motif(0).unwrap(), "mr1|0063c643f50|006|00c4360!");
            assert_eq!(engine.capture_pending(0), 3);
            assert_eq!(engine.capture_motif(2), Err("No recent phrase"));
            engine.set_track_drum(1, true);
            assert_eq!(engine.capture_motif(1), Err("Choose a melodic track"));
            assert!(engine.capture_commit(0));
        }
    }

    #[test]
    fn recent_motif_refuses_unrepresentable_chords_and_step_counts() {
        let mut engine = Engine::new(48000, 12000);
        for pitch in 60..69 { engine.live_note_on(0, pitch, 90); }
        assert_eq!(engine.capture_motif(0), Err("8 voices per step"));
        engine.capture_clear();
        let mut output = Vec::new();
        for _ in 0..17 {
            engine.live_note_on(0, 60, 90);
            engine.advance_block(1000, &mut output);
            engine.live_note_off(0, 60);
            engine.advance_block(1000, &mut output);
        }
        assert_eq!(engine.capture_motif(0), Err("32 motif step limit"));
        assert_eq!(engine.capture_pending(0), 17);
    }

    #[test]
    fn scale_finder_observes_the_same_track_phrase_without_consuming_it() {
        for running in [false, true] {
            let mut engine = Engine::new(44100, 12000);
            engine.link_enabled = false;
            if running { engine.play(); }
            engine.live_note_on(0, 60, 100);
            engine.live_note_off(0, 60);
            engine.live_note_on(0, 72, 80);
            engine.live_rendered_note_on(0, 67, 90);
            engine.live_note_off(0, 65); // No onset on F.
            engine.live_note_on(1, 61, 75);
            let before = engine.undo_snapshot();
            let generation = engine.capture_gen;
            for _ in 0..2 {
                assert_eq!(engine.capture_pitch_classes(0), Some(1 | 1 << 7));
                assert_eq!(engine.capture_pitch_classes(1), Some(1 << 1));
                assert_eq!(engine.capture_pitch_classes(2), Some(0));
                assert_eq!(engine.capture_pitch_classes(NUM_TRACKS), None);
            }
            assert_eq!(engine.capture_pending(0), 3);
            assert_eq!(engine.capture_gen, generation);
            assert_eq!(engine.playing, running);
            assert_eq!(engine.undo_snapshot(), before);
            engine.set_track_drum(1, true);
            assert_eq!(engine.capture_pitch_classes(1), Some(0));
            assert!(engine.capture_commit(0));
            let notes = &engine.tracks[0].active().notes;
            assert_eq!(notes.len(), 3);
            assert!(notes.iter().any(|note| note.pitch == 67 && note.rendered));
            assert_eq!(engine.capture_pitch_classes(0), Some(0));
        }
    }

    #[test]
    fn captured_chords_keep_rendered_identity_stopped_running_and_after_reload() {
        for running in [false, true] {
            let mut engine = Engine::new(44100, 12000);
            engine.link_enabled = false;
            play_phrase(&mut engine, running, true);
            assert!(engine.capture_commit(0));
            assert_rendered_take(&engine);
            let saved = crate::persist::serialize(&engine);
            assert!(crate::persist::load(&mut engine, &saved));
            assert_rendered_take(&engine);
            engine.play();
            let mut output = Vec::new();
            engine.advance_block(44100, &mut output);
            assert!(output.iter().any(|event| matches!(event, OutEvent::RenderedOn {track:0,..})));
            assert!(!output.iter().any(|event| matches!(event, OutEvent::NoteOn {track:0,..})));
        }
    }

    #[test]
    fn capture_tempo_selection_keeps_generated_voices_rendered() {
        let mut engine = Engine::new(44100, 12000);
        engine.link_enabled = false;
        play_phrase(&mut engine, false, true);
        assert!(engine.capture_commit(0));
        let candidates = engine.cap_guess.as_ref().unwrap().n;
        assert!(candidates > 1);
        for candidate in 0..candidates {
            engine.capture_select(candidate);
            assert_rendered_take(&engine);
        }
    }

    #[test]
    fn capture_raw_follower_notes_keep_their_original_input_key() {
        for running in [false, true] {
            let mut engine = Engine::new(44100, 12000);
            engine.link_enabled = false;
            engine.follower_input_context("fic1,0,1,1");
            play_phrase(&mut engine, running, false);
            engine.follower_input_context("fic1,2,2,1");
            assert!(engine.capture_commit(0));
            let notes = &engine.tracks[0].active().notes;
            assert_eq!(notes.len(), 24);
            assert!(notes.iter().all(|note| !note.rendered));
            assert!(notes.iter().all(|note| note.input_key == crate::follower_input::InputKey::new(0,1)));
        }
    }
}
