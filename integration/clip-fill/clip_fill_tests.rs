use crate::{engine::{Engine,OutEvent},clip::Clip,follower_input::InputKey,part_settings::Settings,command::apply_batch};
fn setup()->Engine {
    let mut engine=Engine::new(48000,12000);
    let mut pitch=Clip::new();pitch.input_key=InputKey::new(2,1);
    for (step,tick,note) in [(16,384,60),(16,384,64),(24,576,67)]{pitch.add_note_raw(step,tick,24,note,80);}
    pitch.set_loop(16,16);pitch.notes[2].actions=Some([7;52]);engine.tracks[1].clips[3]=pitch;
    let mut rhythm=Clip::new();
    for (step,tick,pitch) in [(32,768,36),(32,768,38),(36,864,42),(44,1056,36)]{rhythm.add_note_raw(step,tick,48,pitch,100);}
    rhythm.set_loop(32,16);engine.tracks[4].clips[2]=rhythm;engine.tracks[1].active_clip=3;engine.tracks[4].active_clip=2;engine
}
fn write(engine:&mut Engine,request:&str,out:&mut Vec<OutEvent>)->String {
    let preview=engine.fill_preview(request);assert!(!preview.starts_with("error:"),"{preview}");
    let command=format!("clipfill 2 5 {} {request} {} {} own",engine.fill_target("2_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
    apply_batch(engine,&command,out);command
}

#[test]
fn fill_accent_mix_uses_each_selected_voice_and_preserves_the_rhythm() {
    let mut engine=setup();
    let mut out=Vec::new();
    // The two voices straddle the full MIDI range. The later group is very soft.
    for (note,velocity) in engine.tracks[1].clips[3].notes.iter_mut().zip([127,1,7]) {note.vel=velocity;}
    for (note,velocity) in engine.tracks[4].clips[2].notes.iter_mut().zip([1,2,127,3]) {note.vel=velocity;}
    let cases=[(0,[2,2,127,3,3]),(25,[33,2,97,34,3]),(50,[65,2,67,65,2]),
        (75,[96,1,37,96,2]),(100,[127,1,7,127,1])];
    for (amount,expected) in cases {
        let request=format!("1_3_4_2_1_0_0_0_{amount}");
        let before=engine.undo_snapshot();
        let preview=engine.fill_preview(&request);
        assert_eq!(engine.undo_snapshot(),before);
        if amount==0 {assert_eq!(preview,engine.fill_preview("1_3_4_2_1_0"));}
        apply_batch(&mut engine,"usnap 118",&mut out);
        write(&mut engine,&request,&mut out);
        assert!(engine.part_result.starts_with("Filled"));
        let notes=&engine.tracks[2].clips[5].notes;
        assert_eq!(notes.iter().map(|note|note.vel).collect::<Vec<_>>(),expected);
        assert_eq!(notes.iter().map(|note|(note.tick,note.gate,note.pitch)).collect::<Vec<_>>(),
            [(0,48,60),(0,48,64),(96,48,67),(288,48,60),(288,48,64)]);
        apply_batch(&mut engine,"ucommit 118;uswap 118 119",&mut out);
        assert_eq!(engine.undo_snapshot(),before);
    }
    assert_eq!(engine.fill_preview("1_3_4_2_1_1_1_2_0"),engine.fill_preview("1_3_4_2_1_1_1_2"));
    for bad in ["1_3_4_2_1_0_0_0_101","1_3_4_2_1_2_0_0_50","1_3_4_2_1_3_0_0_50","1_3_0_0_1_4_0_0_50"] {
        assert!(engine.fill_preview(bad).starts_with("error:"),"{bad}");
    }
}

#[test]
fn recent_taps_and_rotated_library_groups_mix_in_fit_and_reject_stale_accents() {
    let mut engine=setup();
    let mut out=Vec::new();
    engine.live_note_on(3,60,41);engine.advance_block(2500,&mut out);engine.live_note_off(3,60);
    let request="16_11_3_8_1_1_0_0_50";
    let preview=engine.fill_preview(request);
    assert!(preview.contains("0,10,48,72;0,10,64,66"),"{preview}");
    let rotated=engine.fill_preview("16_11_3_8_1_1_1_0_50");
    assert!(rotated.contains("0,10,55,60"),"{rotated}");
    let different="16_11_3_8_1_1_0_0_100";
    let target=engine.fill_target("2_5");
    let command=format!("clipfill 2 5 {target} {different} {} {} own",preview.split('|').next().unwrap(),Settings::comp().wire());
    apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.contains("Source changed"));assert_eq!(engine.fill_target("2_5"),target);
    write(&mut engine,request,&mut out);
    assert!(engine.part_result.starts_with("Filled"));assert_eq!(engine.capture_pending(3),1);
}

#[test]
fn recent_rhythm_keeps_tap_timing_velocities_and_gates_while_the_pitch_clip_supplies_chords(){
    for running in [false,true] {
        let mut engine=setup();
        engine.link_enabled=false;
        engine.set_track_drum(4,true);
        if running {engine.play();}
        let mut output=Vec::new();
        // At 48 kHz and 120 BPM one sequencer tick is 250 frames.
        engine.advance_block(6000,&mut output);
        let phase=if running {24} else {0};
        engine.live_note_on(4,36,73);engine.live_note_on(4,42,111);
        engine.advance_block(2250,&mut output);engine.live_note_off(4,42);
        engine.advance_block(1250,&mut output);engine.live_note_off(4,36);
        engine.live_note_on(7,40,125);engine.live_note_off(7,40);
        engine.advance_block(10250,&mut output);
        engine.live_note_on(4,38,82);engine.advance_block(3250,&mut output);engine.live_note_off(4,38);
        let request="1_3_4_8_2_0";
        let before=engine.undo_snapshot();
        let preview=engine.fill_preview(request);
        let first=format!("{phase},14,60,111;{phase},14,64,111;{},13,67,82",phase+55);
        assert!(preview.contains(&first),"{preview}");
        assert_eq!(engine.fill_preview(request),preview);assert_eq!(engine.undo_snapshot(),before);
        let fit=engine.fill_preview("1_3_4_8_2_1");
        assert!(fit.contains(&format!("{},13,60,82;{},13,64,82",phase+55,phase+55)),"{fit}");
        let rotated=engine.fill_preview("1_3_4_8_2_0_0_1");
        assert!(rotated.contains(&format!("{},14,60,111",phase+24)),"{rotated}");
        apply_batch(&mut engine,"usnap 91",&mut output);
        write(&mut engine,request,&mut output);
        assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
        apply_batch(&mut engine,"ucommit 91",&mut output);
        let clip=&engine.tracks[2].clips[5];
        assert_eq!(clip.notes.len(),6);
        assert!(clip.notes.iter().all(|note|note.input_key==InputKey::new(2,1)));
        assert_eq!(clip.notes[2].actions,Some([7;52]));
        assert_eq!(clip.notes[3].tick,384+phase);
        assert_eq!(engine.capture_pending(4),3);
        apply_batch(&mut engine,"uswap 91 92",&mut output);
        assert_eq!(engine.undo_snapshot(),before);
    }
}

#[test]
fn recent_rhythm_rejects_missing_held_and_stale_material_without_editing_the_destination(){
    let mut engine=setup();let mut output=Vec::new();
    let request="1_3_4_8_1_0";
    assert_eq!(engine.fill_preview(request),"error:No recent taps on this track");
    engine.live_note_on(4,36,1);
    assert_eq!(engine.fill_preview(request),"error:Release taps first");
    engine.live_note_off(4,36);
    let preview=engine.fill_preview(request);
    assert!(preview.contains("0,1,60,1;0,1,64,1"));
    let target=engine.fill_target("2_5");
    engine.advance_block(12000,&mut output);engine.live_note_on(4,38,100);engine.live_note_off(4,38);
    let command=format!("clipfill 2 5 {target} {request} {} {} own",preview.split('|').next().unwrap(),Settings::comp().wire());
    apply_batch(&mut engine,&command,&mut output);
    assert!(engine.part_result.contains("Source changed"),"{}",engine.part_result);assert_eq!(engine.fill_target("2_5"),target);
    assert_eq!(engine.capture_pending(4),2);assert!(engine.capture_commit(4));
}

#[test]
fn recent_pitch_matches_a_saved_phrase_for_original_sequence_fit_and_event_heads() {
    let mut engine = setup();
    let mut output = Vec::new();
    engine.tracks[1].clips[3].transpose = 5;
    engine.follower_input_context("fic1,0,1,2");
    engine.record_actions[1][67] = Some([7; 52]);
    engine.live_note_on(1, 67, 102);
    engine.live_note_on(1, 60, 91);
    engine.advance_block(2500, &mut output);
    engine.live_note_off(1, 60);
    engine.advance_block(2500, &mut output);
    engine.live_note_off(1, 67);
    engine.follower_input_context("fic1,2,2,2");
    engine.advance_block(10000, &mut output);
    engine.live_note_on(1, 65, 78);
    engine.advance_block(2000, &mut output);
    engine.live_note_off(1, 65);

    // Independent reference in concert pitch. The original attack order differs
    // from both pitch order and release order.
    let mut saved = Clip::new();
    saved.add_note_raw(0, 0, 20, 67, 102);
    saved.add_note_raw(0, 0, 10, 60, 91);
    saved.add_note_raw(2, 60, 8, 65, 78);
    saved.notes[0].actions = Some([7; 52]);
    saved.notes[0].input_key = InputKey::new(0, 1);
    saved.notes[1].input_key = InputKey::new(0, 1);
    saved.notes[2].input_key = InputKey::new(2, 2);
    engine.tracks[1].clips[0] = saved;
    let pitch = engine.capture_pitch_clip(1).unwrap();
    assert_eq!(pitch.notes, engine.tracks[1].clips[0].notes);
    assert_eq!(pitch.length_steps, 16);
    let before = engine.undo_snapshot();
    for config in ["4_2_1_0","4_2_1_1","4_2_1_2","1_1_1_3","1_2_2_3_1_2"] {
        let recent = engine.fill_preview(&format!("1_8_{config}"));
        let saved = engine.fill_preview(&format!("1_0_{config}"));
        assert!(!recent.starts_with("error:"), "{recent}");
        assert_eq!(recent.split_once('|').unwrap().1, saved.split_once('|').unwrap().1, "{config}");
    }
    assert_eq!(engine.undo_snapshot(), before);
    apply_batch(&mut engine, "usnap 7", &mut output);
    write(&mut engine, "1_8_1_1_1_3", &mut output);
    apply_batch(&mut engine, "ucommit 7", &mut output);
    assert!(engine.part_result.starts_with("Filled"), "{}", engine.part_result);
    let filled = &engine.tracks[2].clips[5];
    assert!(filled.notes.iter().any(|note| note.pitch == 67 && note.actions == Some([7;52])));
    assert!(filled.notes.iter().any(|note| note.pitch == 65 && note.input_key == InputKey::new(2,2)));
    assert_eq!(engine.capture_pending(1), 3);
    apply_batch(&mut engine, "uswap 7 8", &mut output);
    assert_eq!(engine.undo_snapshot(), before);
}

#[test]
fn recent_pitch_reverse_heads_meet_and_retrigger_one_middle_note() {
    let mut engine = setup();
    let mut output = Vec::new();
    engine.follower_input_context("fic1,0,1,2");
    for chord in [&[60,64][..], &[67][..], &[69][..]] {
        for &pitch in chord { engine.live_note_on(1, pitch, 95); }
        engine.advance_block(6000, &mut output);
        for &pitch in chord { engine.live_note_off(1, pitch); }
    }
    write(&mut engine, "1_8_2_1_1_3", &mut output);
    assert!(engine.part_result.starts_with("Filled"));
    let clip = &engine.tracks[2].clips[5];
    let pitches_at = |tick| clip.notes.iter().filter(|note| note.tick == tick)
        .map(|note| note.pitch).collect::<Vec<_>>();
    assert_eq!(pitches_at(0), [60,64,69]);
    assert_eq!(pitches_at(96), [67]);
    assert_eq!(pitches_at(192), [69,60,64]);
}

#[test]
fn recent_pitch_refuses_unsafe_inputs_and_rechecks_the_take_on_write() {
    let mut engine = setup();
    let mut output = Vec::new();
    let request = "1_8_4_2_1_0";
    let target = engine.fill_target("2_5");
    assert!(engine.fill_preview(request).starts_with("error:No recent"));
    engine.live_note_on(1, 60, 100);
    assert!(engine.fill_preview(request).contains("Release taps"));
    engine.live_note_off(1, 60);
    assert!(engine.fill_preview(request).contains("needs saved input key"));
    engine.capture_clear();
    engine.live_rendered_note_on(1, 72, 90);
    engine.live_note_off(1, 72);
    assert!(engine.fill_preview(request).contains("Use Capture for rendered notes"));
    assert!(engine.fill_preview("1_3_1_8_1_0").contains(",90"));
    engine.set_track_drum(1, true);
    assert!(engine.fill_preview(request).contains("melodic pitch track"));
    engine.set_track_drum(1, false);
    engine.capture_clear();
    engine.follower_input_context("fic1,0,1,2");
    engine.live_note_on(1, 64, 90);
    engine.live_note_off(1, 64);
    let preview = engine.fill_preview(request);
    let signature = preview.split_once('|').unwrap().0;
    engine.advance_block(6000, &mut output);
    engine.live_note_on(1, 67, 110);
    engine.live_note_off(1, 67);
    let command = format!("clipfill 2 5 {target} {request} {signature} {} own", Settings::comp().wire());
    apply_batch(&mut engine, &command, &mut output);
    assert!(engine.part_result.contains("Source changed"));
    assert_eq!(engine.fill_target("2_5"), target);
    assert_eq!(engine.capture_pending(1), 2);
    write(&mut engine, "1_8_1_8_1_0", &mut output);
    assert!(engine.part_result.starts_with("Filled"));
    assert!(engine.capture_commit(1));
}

#[test] fn actor_library_styles_fill_without_a_source_clip_or_transport_changes(){
    for (bank,count) in [(16,crate::part_catalog::NAMES.len()),(17,crate::part_catalog::BASS_NAMES.len())] {
        for choice in 0..count {
            let mut engine=Engine::new(48000,12000);let mut output=Vec::new();
            let expected=crate::part_load::prepare_part(if bank==16{"stock"}else{"bass"},&choice.to_string()).unwrap();
            let before=engine.undo_snapshot();let request=format!("{bank}_{choice}_99_99_0_2");
            let preview=engine.fill_preview(&request);assert!(!preview.starts_with("error:"),"{preview}");
            assert_eq!(engine.undo_snapshot(),before,"library previews do not occupy a source clip");
            apply_batch(&mut engine,"usnap 101",&mut output);
            write(&mut engine,&request,&mut output);
            apply_batch(&mut engine,"ucommit 101",&mut output);
            assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
            let filled=&engine.tracks[2].clips[5];
            assert_eq!(filled.notes,expected.clip.notes);assert_eq!(filled.recipe,expected.clip.recipe);
            assert_eq!(filled.input_key,expected.clip.input_key);assert_eq!(filled.length_steps,expected.clip.length_steps);
            assert!(!engine.playing);assert_eq!(engine.tracks[2].playing_slot,None);assert_eq!(engine.tracks[2].active_clip,0);
            apply_batch(&mut engine,"uswap 101 102",&mut output);assert_eq!(engine.undo_snapshot(),before);
            write(&mut engine,&format!("{bank}_{choice}_99_99_3_2"),&mut output);
            let mut expected_attacks=Vec::new();
            for start in (0..48).step_by(usize::from(expected.clip.length_steps)) {
                for note in &expected.clip.notes {
                    let step=start+note.step;
                    if step<48 {expected_attacks.push((step,note.pitch));}
                }
            }
            let attacks=engine.tracks[2].clips[5].notes.iter().map(|note|(note.step,note.pitch)).collect::<Vec<_>>();
            assert_eq!(attacks,expected_attacks);
            assert_eq!(engine.tracks[2].clips[5].length_steps,48);
            assert!(engine.fill_preview(&format!("{bank}_{choice}_99_99_1_0")).starts_with("error:"));
        }
    }
}

#[test]
fn every_library_style_borrows_rhythm_like_its_loaded_clip() {
    for (bank,count) in [(16,crate::part_catalog::NAMES.len()),(17,crate::part_catalog::BASS_NAMES.len())] {
        for choice in 0..count {
            let mut engine=setup();
            let mut output=Vec::new();
            let before=engine.undo_snapshot();
            for alignment in [0,1] {
                let suffix=format!("4_2_2_{alignment}_1_3");
                let request=format!("{bank}_{choice}_{suffix}");
                let preview=engine.fill_preview(&request);
                assert!(!preview.starts_with("error:"),"{request}: {preview}");
                assert_eq!(engine.undo_snapshot(),before);
                apply_batch(&mut engine,"usnap 111",&mut output);
                write(&mut engine,&request,&mut output);
                let direct=engine.tracks[2].clips[5].clone();
                assert!(engine.part_result.starts_with("Filled"));
                assert!(direct.notes.iter().all(|note|note.vel==100&&note.gate==48.min(768-note.tick)));
                apply_batch(&mut engine,"ucommit 111;uswap 111 112",&mut output);
                assert_eq!(engine.undo_snapshot(),before);
                let mut loaded=setup();
                loaded.tracks[1].clips[0]=if bank==16{crate::part_catalog::comp(choice)}else{crate::part_catalog::bass(choice)}.unwrap();
                write(&mut loaded,&format!("1_0_{suffix}"),&mut output);
                let reference=&loaded.tracks[2].clips[5];
                assert_eq!(direct.notes,reference.notes,"bank {bank}, style {choice}, alignment {alignment}");
                assert_eq!(direct.recipe,reference.recipe);
                assert_eq!(direct.input_key,reference.input_key);
            }
        }
    }
}

fn saved_fill_style(engine:&mut Engine)->String {
    engine.tracks[1].clips[0]=crate::part_catalog::comp(1).unwrap();
    engine.auto_label(1,2,"synth:cutoff");engine.tracks[1].lane_base[2]=33;
    let clip=&mut engine.tracks[1].clips[0];
    clip.transpose=-5;clip.recipe.as_mut().unwrap().gate=75;
    clip.notes[0].pressure=vec![(1,90),(12,45)];
    clip.notes[0].actions=Some([0;52]);
    clip.set_lock(2,2,91);
    let payload=engine.part_export(1);assert!(!payload.starts_with("error:"),"{payload}");payload
}
fn stage_saved_fill(engine:&mut Engine,payload:&str,output:&mut Vec<OutEvent>)->usize {
    let choice=crate::part_catalog::NAMES.len();
    apply_batch(engine,&format!("filllibrary 16 {choice} {payload}"),output);choice
}
#[test]
fn saved_style_uses_tap_gates_and_checks_both_donors_before_writing() {
    let mut engine=setup();
    let mut output=Vec::new();
    engine.tracks[1].active_clip=0;
    engine.tracks[1].clips[0]=crate::part_catalog::comp(11).unwrap();
    engine.tracks[1].clips[0].recipe.as_mut().unwrap().gate=55;
    engine.tracks[1].clips[0].transpose=-5;
    let payload=engine.part_export(1);
    let choice=stage_saved_fill(&mut engine,&payload,&mut output);
    let request=format!("16_{choice}_3_8_1_0");
    engine.live_note_on(3,42,110);engine.advance_block(2500,&mut output);engine.live_note_off(3,42);
    let target=engine.fill_target("2_5");
    let reviewed=|engine:&Engine| {
        let preview=engine.fill_preview(&request);
        assert!(!preview.starts_with("error:"),"{preview}");
        format!("clipfill 2 5 {target} {request} {} {} own",preview.split('|').next().unwrap(),Settings::comp().wire())
    };
    let command=reviewed(&engine);
    engine.advance_block(10000,&mut output);
    engine.live_note_on(3,45,72);engine.advance_block(3750,&mut output);engine.live_note_off(3,45);
    apply_batch(&mut engine,&command,&mut output);
    assert!(engine.part_result.contains("Source changed"));assert_eq!(engine.fill_target("2_5"),target);
    let command=reviewed(&engine);
    engine.tracks[1].clips[0].transpose=-7;
    let replacement=engine.part_export(1);
    stage_saved_fill(&mut engine,&replacement,&mut output);
    apply_batch(&mut engine,&command,&mut output);
    assert!(engine.part_result.contains("Source changed"));assert_eq!(engine.fill_target("2_5"),target);
    write(&mut engine,&request,&mut output);
    let result=&engine.tracks[2].clips[5];
    assert_eq!(result.transpose,-7);assert_eq!(result.recipe.as_ref().unwrap().gate,100);
    assert!(result.notes.iter().any(|note|(note.tick,note.gate,note.vel)==(0,10,110)));
    assert!(result.notes.iter().any(|note|(note.tick,note.gate,note.vel)==(50,15,72)));
    assert_eq!(engine.capture_pending(3),2);
}
#[test] fn saved_library_fill_preserves_expression_defaults_and_named_automation(){
    let mut engine=Engine::new(48000,12000);let mut output=Vec::new();let payload=saved_fill_style(&mut engine);
    engine.auto_label(2,4,"synth:cutoff");engine.tracks[2].lane_base[4]=100;
    engine.tracks[2].clips[6].set_lock(4,0,52);
    let before=engine.undo_snapshot();engine.dirty=false;
    let choice=stage_saved_fill(&mut engine,&payload,&mut output);
    assert!(output.is_empty());assert!(!engine.dirty);assert_eq!(engine.undo_snapshot(),before);
    assert!(engine.fill_preview(&format!("16_{choice}_4_2_1_1")).contains("Use Original"));
    let request=format!("16_{choice}_99_99_0_2");
    apply_batch(&mut engine,"usnap 103",&mut output);write(&mut engine,&request,&mut output);
    apply_batch(&mut engine,"ucommit 103",&mut output);
    assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
    let clip=&engine.tracks[2].clips[5];
    assert_eq!(clip.notes[0].pressure,vec![(1,90),(12,45)]);
    assert_eq!(clip.notes[0].actions,Some([0;52]));assert_eq!(clip.transpose,-5);
    assert_eq!(clip.recipe.as_ref().unwrap().gate,75);
    assert_eq!(clip.lock_at(4,2),Some(91));
    for step in [0,4,8,12]{assert_eq!(clip.lock_at(4,step),Some(33));}
    assert_eq!(engine.tracks[2].lane_base[4],100);assert_eq!(engine.tracks[2].clips[6].lock_at(4,0),Some(52));
    assert!(output.contains(&OutEvent::RecipeLanes{track:2}));
    let saved=crate::persist::serialize(&engine);let mut restored=Engine::new(48000,12000);
    assert!(crate::persist::load(&mut restored,&saved));
    assert_eq!(restored.tracks[2].clips[5].notes,clip.notes);
    assert_eq!(restored.tracks[2].clips[5].recipe,clip.recipe);
    assert_eq!(restored.tracks[2].lane_label,engine.tracks[2].lane_label);
    assert!(restored.fill_preview(&request).starts_with("error:"),"transient library selection is not saved in a Set");
    apply_batch(&mut engine,"uswap 103 104",&mut output);assert_eq!(engine.undo_snapshot(),before);
    write(&mut engine,&format!("16_{choice}_99_99_2_2"),&mut output);
    let repeated=&engine.tracks[2].clips[5];assert_eq!(repeated.notes.len(),8);
    assert_eq!(repeated.notes[4].pressure,vec![(1,90),(12,45)]);
    assert_eq!(repeated.lock_at(4,18),Some(91));assert_eq!(repeated.lock_at(4,16),Some(33));
}
#[test] fn saved_style_length_retains_loop_window_conditions_and_timing_settings(){
    let mut engine=Engine::new(48000,12000);let mut output=Vec::new();saved_fill_style(&mut engine);
    let source=&mut engine.tracks[1].clips[0];
    for note in &mut source.notes{note.tick+=384;note.step+=16;}
    for lock in &mut source.locks{lock.step+=16;}
    source.set_loop(16,16);source.set_trig_cond(16,16,None,1,2);source.quant=45;source.scale_num=2;
    source.grid_gates.push(crate::grid::Gate{start:384,end:480,lane:0});
    let payload=engine.part_export(1);let choice=stage_saved_fill(&mut engine,&payload,&mut output);
    let request=format!("16_{choice}_99_99_0_2");
    let preview=engine.fill_preview(&request);assert!(preview.split('|').nth(3).unwrap().starts_with("0,"));
    write(&mut engine,&request,&mut output);assert!(engine.part_result.starts_with("Filled"));
    let filled=&engine.tracks[2].clips[5];let source=&engine.tracks[1].clips[0];
    assert_eq!(filled.notes,source.notes);assert_eq!(filled.loop_start_steps,16);
    assert_eq!(filled.trigs,source.trigs);assert_eq!(filled.quant,45);assert_eq!(filled.scale_num,2);
    assert_eq!(filled.grid_gates.len(),1);
    assert!(engine.fill_preview(&format!("16_{choice}_99_99_2_2")).contains("Style length"));
}
#[test] fn library_staging_and_lane_failures_never_replace_the_wrong_material(){
    let mut engine=Engine::new(48000,12000);let mut output=Vec::new();let payload=saved_fill_style(&mut engine);
    let choice=stage_saved_fill(&mut engine,&payload,&mut output);let request=format!("16_{choice}_0_0_0_2");
    let preview=engine.fill_preview(&request);
    let command=format!("clipfill 2 5 {} {request} {} {} own",engine.fill_target("2_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
    engine.tracks[1].clips[0].notes[0].vel=17;
    let changed=engine.part_export(1);stage_saved_fill(&mut engine,&changed,&mut output);
    let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut output);
    assert!(engine.part_result.contains("Source changed"));assert_eq!(engine.undo_snapshot(),before);
    apply_batch(&mut engine,&format!("filllibrary 16 {} broken",crate::part_catalog::NAMES.len()),&mut output);
    assert!(engine.fill_preview(&request).starts_with("error:"),"failed staging cannot reuse old material");
    stage_saved_fill(&mut engine,&payload,&mut output);
    for lane in 0..8 {engine.auto_label(2,lane,&format!("synth:unrelated{lane}"));}
    let before=engine.undo_snapshot();write(&mut engine,&request,&mut output);
    assert!(engine.part_result.contains("No free automation lane"));assert_eq!(engine.undo_snapshot(),before);
    engine.recording=true;write(&mut engine,&request,&mut output);
    assert!(engine.part_result.contains("recording"));assert_eq!(engine.undo_snapshot(),before);
}
#[test] fn stopped_clips_compose_chord_groups_and_input_intent_without_launching(){
    let mut engine=setup();let mut out=Vec::new();write(&mut engine,"1_3_4_2_1_0",&mut out);
    assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
    let clip=&engine.tracks[2].clips[5];
    assert_eq!(clip.notes.iter().map(|note|(note.tick,note.pitch)).collect::<Vec<_>>(),vec![(0,60),(0,64),(96,67),(288,60),(288,64)]);
    assert_eq!(clip.notes[2].actions,Some([7;52]));assert!(clip.notes.iter().all(|note|note.input_key==InputKey::new(2,1)&&!note.rendered));
    assert_eq!(clip.length_steps,16);assert!(!engine.playing);assert_eq!(engine.tracks[2].playing_slot,None);assert_eq!(engine.tracks[2].active_clip,0);
}
#[test] fn fit_selects_by_target_phase_and_repeat_keeps_rhythm_period(){
    let mut engine=setup();let mut out=Vec::new();write(&mut engine,"1_3_4_2_2_1",&mut out);
    let clip=&engine.tracks[2].clips[5];
    assert_eq!(clip.notes.iter().filter(|note|note.pitch==67).map(|note|note.tick).collect::<Vec<_>>(),vec![384,480,672]);
    assert_eq!(clip.length_steps,32);
}
#[test] fn pitch_and_rhythm_rotation_are_independent_previewed_and_undoable(){
    let mut engine=setup();let mut output=Vec::new();
    let original=engine.fill_preview("1_3_4_2_1_0");
    assert_eq!(original,engine.fill_preview("1_3_4_2_1_0_0_0"),
        "zero phase offsets are exactly backward compatible");
    let pitch_preview=engine.fill_preview("1_3_4_2_1_0_1_0");
    let rhythm_preview=engine.fill_preview("1_3_4_2_1_0_0_1");
    let both_preview=engine.fill_preview("1_3_4_2_1_0_1_1");
    assert_ne!(pitch_preview,original);assert_ne!(rhythm_preview,original);
    assert_ne!(both_preview,pitch_preview);assert_ne!(both_preview,rhythm_preview);
    assert_eq!(engine.tracks[2].clips[5].notes.len(),0,"previews never write");
    let snapshot=engine.undo_snapshot();
    apply_batch(&mut engine,"usnap 91",&mut output);
    write(&mut engine,"1_3_4_2_1_0_1_1",&mut output);
    apply_batch(&mut engine,"ucommit 91",&mut output);
    assert!(engine.part_result.starts_with("Filled"));
    let clip=&engine.tracks[2].clips[5];
    assert_eq!(clip.notes.iter().map(|n|(n.tick,n.pitch)).collect::<Vec<_>>(),
        vec![(24,67),(120,60),(120,64),(312,67)]);
    assert_eq!(clip.notes[1].actions,None);
    assert_eq!(clip.notes[0].actions,Some([7;52]),"recorded note operations travel with their pitch group");
    assert!(clip.notes.iter().all(|n|n.input_key==InputKey::new(2,1)));
    apply_batch(&mut engine,"uswap 91 92",&mut output);
    assert_eq!(engine.undo_snapshot(),snapshot,"one Undo restores original clip and routing");
    let restored=engine.fill_preview("1_3_4_2_1_0");
    assert_eq!(restored.split_once('|').unwrap().1,original.split_once('|').unwrap().1,
        "Undo restores the identical music; internal source revisions may change");
    assert!(engine.fill_preview("1_3_4_2_1_2_1_0").contains("Original"));
    assert!(engine.fill_preview("1_3_4_2_1_0_16_0").contains("rotation"));
    assert!(engine.fill_preview("1_3_4_2_1_0_1").contains("Invalid sources"));
    assert!(engine.fill_preview("4_2_4_2_1_2_0_1").contains("Original"),
        "drum Original mode never alters kit lane identity implicitly");
}
#[test] fn rotated_fit_retains_group_alignment_and_stale_signature_protection(){
    let mut engine=setup();let mut output=Vec::new();
    let preview=engine.fill_preview("1_3_4_2_2_1_1_2");
    assert!(!preview.starts_with("error:"),"{preview}");
    let command=format!("clipfill 2 5 {} 1_3_4_2_2_1_1_2 {} {} own",
        engine.fill_target("2_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
    engine.tracks[4].clips[2].notes[0].gate+=1;
    let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut output);
    assert!(engine.part_result.contains("Source changed"));
    assert_eq!(engine.undo_snapshot(),before);
    let request="1_3_4_2_2_1_1_2";
    write(&mut engine,request,&mut output);
    assert!(engine.part_result.starts_with("Filled"));
    assert!(engine.tracks[2].clips[5].notes.iter().all(|n|n.input_key==InputKey::new(2,1)));
}
#[test] fn stale_sources_destination_recording_and_capacity_reject_atomically(){
    let mut engine=setup();let mut out=Vec::new();let command=write(&mut engine,"1_3_4_2_1_0",&mut out);
    let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut out);assert!(engine.part_result.contains("Destination changed"));assert_eq!(engine.undo_snapshot(),before);
    let preview=engine.fill_preview("1_3_4_2_1_0");let command=format!("clipfill 2 5 {} 1_3_4_2_1_0 {} {} keep",engine.fill_target("2_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
    engine.tracks[4].clips[2].notes[0].gate+=1;let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.contains("Source changed"));assert_eq!(engine.undo_snapshot(),before);
    engine.recording=true;apply_batch(&mut engine,&command,&mut out);assert!(engine.part_result.contains("recording"));assert_eq!(engine.undo_snapshot(),before);
    engine.recording=false;
    let mut dense=Clip::new();dense.input_key=InputKey::new(0,1);dense.set_loop(0,1);for pitch in 0..8{dense.add_note_raw(0,0,24,60+pitch,100);}dense.length_steps=1;engine.tracks[1].clips[3]=dense.clone();engine.tracks[4].clips[2]=dense;
    assert!(engine.fill_preview("1_3_4_2_16_0").contains("capacity"));
}
#[test] fn playback_flags_do_not_expire_preview_and_fill_undo_restores_weaving(){
    let mut engine=setup();let mut out=Vec::new();engine.source_route_set("2 1 1 3 4 2 0");
    let preview=engine.fill_preview("1_3_4_2_1_0");
    engine.tracks[1].clips[3].notes[0].fired=true;engine.tracks[1].clips[3].notes[0].suppress=true;
    assert_eq!(engine.fill_preview("1_3_4_2_1_0"),preview);
    let before=engine.undo_snapshot();apply_batch(&mut engine,"usnap 21",&mut out);write(&mut engine,"1_3_4_2_1_0",&mut out);apply_batch(&mut engine,"ucommit 21",&mut out);
    assert!(!engine.source_routes[2].enabled);let saved=crate::persist::serialize(&engine);let mut restored=Engine::new(48000,12000);assert!(crate::persist::load(&mut restored,&saved));assert_eq!(restored.tracks[2].clips[5].notes.len(),5);
    apply_batch(&mut engine,"uswap 21 22",&mut out);assert_eq!(engine.undo_snapshot(),before);
}
#[test] fn written_clip_uses_ordinary_scheduler_and_balanced_note_ownership(){
    let mut engine=setup();let mut out=Vec::new();engine.tracks[1].clips[3].notes[2].actions=None;write(&mut engine,"1_3_4_2_1_0",&mut out);
    engine.tracks[2].active_clip=5;engine.tracks[2].playing_slot=Some(5);engine.playing=true;
    for _ in 0..800 {engine.advance_block(250,&mut out);}engine.stop(&mut out);
    for pitch in [60,64,67]{let ons=out.iter().filter(|event|matches!(event,OutEvent::NoteOn{track:2,pitch:note,..} if *note==pitch)).count();let offs=out.iter().filter(|event|matches!(event,OutEvent::NoteOff{track:2,pitch:note} if *note==pitch)).count();assert!(ons>0);assert_eq!(ons,offs);}
}
#[test] fn raw_pitches_and_live_timing_are_not_silently_reinterpreted(){
    let mut engine=setup();engine.tracks[1].clips[3].input_key=None;for note in &mut engine.tracks[1].clips[3].notes {note.input_key=None;}
    assert!(engine.fill_preview("1_3_4_2_1_0").contains("input key"));
    engine=setup();engine.tracks[4].clips[2].quant=1;assert!(engine.fill_preview("1_3_4_2_1_0").contains("timing"));
    assert!(engine.fill_preview("99_0_4_2_1_0").contains("Invalid"));assert!(engine.fill_preview("1_3_4_2_0_0").contains("length"));
}

fn conductor_settings()->Settings {let mut settings=Settings::comp();settings.0[0]=0;settings.0[1]=0;settings}
fn conductor_write(engine:&mut Engine,request:&str,out:&mut Vec<OutEvent>)->String {
    let preview=engine.fill_preview(request);assert!(!preview.starts_with("error:"),"{preview}");
    let command=format!("clipfill 0 5 {} {request} {} {} own",engine.fill_target("0_5"),preview.split('|').next().unwrap(),conductor_settings().wire());
    apply_batch(engine,&command,out);command
}
#[test] fn conductor_descriptor_without_input_key_keeps_intent_ties_and_rests(){
    let mut engine=setup();let mut out=Vec::new();
    let mut actions=[0;52];actions[0]=0xc858001f00000000|0x91|(0xab5<<12);
    let source=&mut engine.tracks[1].clips[3];source.notes.truncate(1);source.input_key=None;
    source.notes[0].input_key=None;source.notes[0].actions=Some(actions);source.notes[0].gate=192;
    let original=source.notes[0].clone();
    apply_batch(&mut engine,"usnap 71",&mut out);let before=engine.undo_snapshot();
    conductor_write(&mut engine,"1_3_4_2_2_2",&mut out);assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
    let clip=&engine.tracks[0].clips[5];assert_eq!(clip.length_steps,32);
    assert_eq!(clip.notes.iter().map(|n|(n.tick,n.gate)).collect::<Vec<_>>(),vec![(0,192),(384,192)]);
    assert!(clip.notes.iter().all(|n|n.actions==original.actions&&n.input_key.is_none()&&!n.rendered));
    assert_eq!(engine.tracks[0].playing_slot,None);assert_eq!(engine.tracks[0].active_clip,0);
    let saved=crate::persist::serialize(&engine);let mut restored=Engine::new(48000,12000);assert!(crate::persist::load(&mut restored,&saved));
    assert_eq!(restored.tracks[0].clips[5].notes[0].actions,Some(actions));
    assert_eq!(restored.tracks[0].clips[5].recipe.as_ref().unwrap().settings,conductor_settings());
    restored.tracks[0].active_clip=5;
    assert!(restored.recipe_edit_param(0,"render_velocity_percent","85"));
    assert_eq!(restored.tracks[0].clips[5].recipe.as_ref().unwrap().settings.0[19],85);
    assert!(!restored.recipe_edit_param(0,"track_role","Follower"));
    apply_batch(&mut engine,"ucommit 71;uswap 71 72",&mut out);assert_eq!(engine.undo_snapshot(),before);
    write(&mut engine,"1_3_4_2_1_0",&mut out);assert!(engine.part_result.contains("conductor destination"));
}
#[test] fn motif_import_can_fill_another_conductor_clip_with_original_silence(){
    let mut engine=Engine::new(48000,12000);let mut out=Vec::new();
    let info=engine.motif_clip_info(0);let info:Vec<_>=info.split(',').collect();
    let words=vec!["0";52].join(",");
    // One tied event, then a timed rest: the existing motif importer owns parsing.
    apply_batch(&mut engine,&format!("mload 0 0 {} 0 384 0 1 0,192,60.100:{words}|192,192:{words}",info[1]),&mut out);
    assert!(engine.motif_load_result.starts_with("Written"));
    conductor_write(&mut engine,"0_0_99_99_2_2",&mut out);assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
    assert_eq!(engine.tracks[0].clips[5].notes.iter().map(|n|(n.tick,n.gate)).collect::<Vec<_>>(),vec![(0,192),(384,192)]);
    engine.tracks[0].clips[0].notes.clear();
    conductor_write(&mut engine,"0_0_99_99_1_2",&mut out);assert!(engine.part_result.starts_with("Filled"));
    assert!(engine.tracks[0].clips[5].notes.is_empty());assert_eq!(engine.tracks[0].clips[5].length_steps,16);
}
#[test] fn conductor_fill_recombines_rhythm_and_rejects_role_changes_atomically(){
    let mut engine=setup();let mut out=Vec::new();conductor_write(&mut engine,"1_3_4_2_1_0",&mut out);
    assert!(engine.part_result.starts_with("Filled"));assert_eq!(engine.tracks[0].clips[5].notes.len(),5);
    engine.tracks[1].clips[3].recipe=Some(crate::clip_recipe::Recipe{name:"Follower".into(),settings:Settings::comp(),gate:100});
    let before=engine.undo_snapshot();conductor_write(&mut engine,"1_3_4_2_1_2",&mut out);
    assert!(engine.part_result.contains("source recipe is a follower"));assert_eq!(engine.undo_snapshot(),before);
}

fn drum_setup()->Engine {
    let mut engine=setup();let mut out=Vec::new();
    apply_batch(&mut engine,"drumout 4 1;drumout 8 1",&mut out);
    let source=&mut engine.tracks[4].clips[2];
    source.notes[0].vel=117;source.notes[1].vel=73;source.notes[2].vel=41;
    source.notes[3].tick=1148;source.notes[3].step=47;source.notes[3].gate=100;
    source.notes[3].pressure=vec![(1,90),(20,60)];
    source.transpose=12;source.input_key=InputKey::new(7,2);
    source.notes[0].input_key=source.input_key;source.notes[0].rendered=true;
    engine
}
fn drum_command(engine:&Engine,request:&str,track:usize,slot:usize)->String {
    let preview=engine.fill_preview(request);assert!(!preview.starts_with("error:"),"{preview}");
    format!("clipfill {track} {slot} {} {request} {} drums own",engine.fill_target(&format!("{track}_{slot}")),preview.split('|').next().unwrap())
}
#[test] fn drum_original_preserves_lanes_accents_gaps_and_repeat_boundaries(){
    let mut engine=drum_setup();let mut out=Vec::new();
    let before=crate::motif_load::fingerprint(&engine.tracks[4].clips[2]);
    let preview=engine.fill_preview("4_2_99_99_2_2");assert!(preview.ends_with("|drums|36,38,42"),"{preview}");
    let command=drum_command(&engine,"4_2_99_99_2_2",8,5);apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
    let clip=&engine.tracks[8].clips[5];
    assert_eq!(clip.notes.iter().map(|note|(note.tick,note.pitch,note.vel,note.gate)).collect::<Vec<_>>(),vec![
        (0,36,117,48),(0,38,73,48),(96,42,41,48),(380,36,100,100),
        (384,36,117,48),(384,38,73,48),(480,42,41,48),(764,36,100,4)]);
    assert_eq!(clip.notes[3].pressure,vec![(1,90),(20,60)]);assert_eq!(clip.notes[7].pressure,vec![(1,90)]);
    assert!(clip.notes.iter().all(|note|note.input_key.is_none()&&note.actions.is_none()&&!note.rendered&&!note.suppress&&!note.fired));
    assert_eq!(clip.transpose,0);assert!(clip.recipe.is_none()&&clip.input_key.is_none());assert_eq!(clip.length_steps,32);
    assert!(!engine.playing);assert_eq!(engine.tracks[8].playing_slot,None);assert_eq!(engine.tracks[8].active_clip,0);
    assert_eq!(crate::motif_load::fingerprint(&engine.tracks[4].clips[2]),before);
    assert!(engine.recipe_bases[8].is_none());
}
#[test] fn drum_fill_undo_save_and_silent_groove_use_existing_clip_ownership(){
    let mut engine=drum_setup();let mut out=Vec::new();
    // Use a persisted-valid source and selection; loading intentionally drops
    // harmonic input attached to rendered notes and selects an existing clip.
    engine.tracks[4].clips[2].notes[0].rendered=false;engine.tracks[8].active_clip=5;
    engine.tracks[8].clips[5].add_note_raw(0,0,12,55,99);let before=engine.undo_snapshot();
    apply_batch(&mut engine,"usnap 81",&mut out);
    let command=drum_command(&engine,"4_2_99_99_2_2",8,5);apply_batch(&mut engine,&command,&mut out);
    apply_batch(&mut engine,"ucommit 81",&mut out);
    let saved=crate::persist::serialize(&engine);let mut restored=Engine::new(48000,12000);assert!(crate::persist::load(&mut restored,&saved));
    assert_eq!(restored.tracks[8].clips[5].notes,engine.tracks[8].clips[5].notes);assert!(restored.drum_output(8));
    apply_batch(&mut engine,"uswap 81 82",&mut out);assert_eq!(engine.undo_snapshot(),before);
    engine.tracks[4].clips[2].notes.clear();let command=drum_command(&engine,"4_2_99_99_2_2",8,5);apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.starts_with("Filled"));assert!(engine.tracks[8].clips[5].notes.is_empty());assert_eq!(engine.tracks[8].clips[5].length_steps,32);
}
#[test] fn drum_fill_rejects_stale_role_source_and_recording_without_mutation(){
    let mut engine=drum_setup();let mut out=Vec::new();
    let command=drum_command(&engine,"4_2_99_99_2_2",8,5);
    engine.set_drum_output(8,false,&mut out);let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.contains("Destination changed"));assert_eq!(engine.undo_snapshot(),before);
    engine.set_drum_output(8,true,&mut out);engine.tracks[4].clips[2].notes[0].vel-=1;let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.contains("Source changed"));assert_eq!(engine.undo_snapshot(),before);
    let command=drum_command(&engine,"4_2_99_99_2_2",8,5);engine.recording=true;let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.contains("recording"));assert_eq!(engine.undo_snapshot(),before);
}
#[test] fn drum_and_melodic_content_cannot_cross_destination_types(){
    let mut engine=drum_setup();let mut out=Vec::new();
    let command=drum_command(&engine,"4_2_99_99_2_2",2,5);let before=engine.undo_snapshot();apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.contains("drum destination"));assert_eq!(engine.undo_snapshot(),before);
    let preview=engine.fill_preview("1_3_4_2_1_0");assert!(!preview.starts_with("error:"));
    let command=format!("clipfill 8 5 {} 1_3_4_2_1_0 {} {} own",engine.fill_target("8_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
    apply_batch(&mut engine,&command,&mut out);assert!(engine.part_result.contains("melodic destination"));assert_eq!(engine.undo_snapshot(),before);
    // Local drum modules use the same native identity as routed drum tracks.
    apply_batch(&mut engine,"tdrum 2 1",&mut out);let command=drum_command(&engine,"4_2_99_99_1_2",2,5);apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.starts_with("Filled"));assert!(engine.recipe_bases[2].is_none());
}
#[test] fn drum_fill_refuses_unsupported_timing_operations_and_capacity(){
    for variation in 0..5 {
        let mut engine=drum_setup();let source=&mut engine.tracks[4].clips[2];
        match variation {
            0=>source.quant=50,
            1=>source.scale_num=2,
            2=>source.locks.push(crate::clip::Lock{lane:0,step:32,val:40}),
            3=>source.notes[0].actions=Some([7;52]),
            _=>source.trigs.push(crate::clip::Trig{step:32,lane:Some(36),props:crate::clip::TrigProps{prob:50,..crate::clip::TrigProps::DEFAULT}}),
        }
        assert!(engine.fill_preview("4_2_99_99_1_2").starts_with("error:"));
    }
    let mut engine=drum_setup();assert!(engine.fill_preview("4_2_1_3_1_0").contains("Original"));
    let source=&mut engine.tracks[4].clips[2];*source=Clip::new();source.length_steps=1;
    for pitch in 0..8 {source.add_note_raw(0,0,12,pitch,100);}
    assert!(engine.fill_preview("4_2_99_99_16_2").contains("capacity"));
}
#[test] fn live_drum_clip_replacement_flushes_old_gates_and_uses_normal_output(){
    let mut engine=drum_setup();let mut out=Vec::new();
    engine.tracks[8].clips[5].add_note_raw(0,0,900,61,90);engine.tracks[8].clips[5].length_steps=16;
    engine.tracks[8].active_clip=5;engine.tracks[8].playing_slot=Some(5);engine.playing=true;
    engine.advance_block(250,&mut out);assert!(out.iter().any(|event|matches!(event,OutEvent::DrumMidi{status:0x90,pitch:61,..})));
    let command=drum_command(&engine,"4_2_99_99_2_2",8,5);apply_batch(&mut engine,&command,&mut out);
    assert!(engine.part_result.starts_with("Filled"));assert_eq!(engine.tracks[8].pos_tick,0);
    assert!(out.iter().any(|event|matches!(event,OutEvent::DrumMidi{status:0x80,pitch:61,..})));
    for _ in 0..800 {engine.advance_block(250,&mut out);}engine.stop(&mut out);
    for pitch in [36,38,42,61] {
        let ons=out.iter().filter(|event|matches!(event,OutEvent::DrumMidi{status:0x90,pitch:note,..} if *note==pitch)).count();
        let offs=out.iter().filter(|event|matches!(event,OutEvent::DrumMidi{status:0x80,pitch:note,..} if *note==pitch)).count();
        assert!(ons>0,"pitch {pitch}");assert_eq!(ons,offs,"pitch {pitch}");
    }
}

#[test] fn sparse_event_heads_preview_write_and_undo_follow_native_fill_contract() {
    let mut engine=setup();let mut output=Vec::new();
    let source_notes=engine.tracks[1].clips[3].notes.clone();
    // A two-onset source becomes a repeated, dual-headed MIDI phrase. No
    // rhythm donor clip needs to be active or contain any events.
    let request="1_3_1_1_1_3";
    let preview=engine.fill_preview(request);
    assert!(!preview.starts_with("error:"),"{preview}");
    assert_eq!(engine.tracks[1].clips[3].notes,source_notes);
    let duration=preview.split('|').nth(1).unwrap().parse::<u32>().unwrap();
    assert_eq!(duration,16*crate::TICKS_PER_STEP);
    let count=preview.split('|').nth(2).unwrap().parse::<usize>().unwrap();
    assert!(count>=8,"sparse sources must produce repeated attacks: {preview}");
    let before=engine.undo_snapshot();
    apply_batch(&mut engine,"usnap 246",&mut output);
    write(&mut engine,request,&mut output);
    apply_batch(&mut engine,"ucommit 246",&mut output);
    assert!(engine.part_result.starts_with("Filled"),"{}",engine.part_result);
    let result=&engine.tracks[2].clips[5];
    assert!(result.notes.iter().any(|note|note.tick==0&&note.pitch==60));
    assert!(result.notes.iter().any(|note|note.tick==0&&note.pitch==67));
    assert!(result.notes.iter().any(|note|note.tick==48));
    assert!(result.notes.iter().all(|note|note.gate<=47));
    assert_eq!(engine.tracks[1].clips[3].notes,source_notes);
    apply_batch(&mut engine,"uswap 246 247",&mut output);
    assert_eq!(engine.undo_snapshot(),before);
}
#[test] fn event_head_settings_use_source_revision_and_reject_invalid_modes() {
    let mut engine=setup();let mut output=Vec::new();
    let request="1_3_2_2_1_3_3_2";
    let initial=engine.fill_preview(request);assert!(!initial.starts_with("error:"));
    engine.tracks[1].clips[3].notes[0].vel=42;
    let changed=engine.fill_preview(request);assert_ne!(initial,changed);
    let before=engine.undo_snapshot();
    let signature=initial.split('|').next().unwrap();
    let command=format!("clipfill 2 5 {} {request} {signature} {} own",
        engine.fill_target("2_5"),Settings::comp().wire());
    apply_batch(&mut engine,&command,&mut output);
    assert!(engine.part_result.contains("Source changed"),"{}",engine.part_result);
    assert_eq!(engine.undo_snapshot(),before);
    for invalid in ["1_3_6_1_1_3","1_3_1_4_1_3","1_3_1_1_1_3_16_0","1_3_1_1_0_3"] {
        assert!(engine.fill_preview(invalid).starts_with("error:"),"{invalid}");
    }
}


#[cfg(test)]
mod recorded_xy_bake_tests {
    use super::*;
    use crate::shared_context::{Event,Value};

    fn setup_head_motion() -> Engine {
        let mut engine=Engine::new(48000,12000);
        engine.tracks[1].clips[0].set_loop(0,16);
        engine.tracks[1].clips[0].input_key=InputKey::new(0,1);
        for (step,tick,pitch) in [(0,0,60),(0,0,64),(8,192,67),(12,288,69)] {
            engine.tracks[1].clips[0].add_note_raw(step,tick,36,pitch,90);
        }
        engine.tracks[2].clips[0].set_loop(0,16);
        for index in 0..8u32 {
            engine.tracks[2].clips[0].add_note_raw((index*2) as u16,index*48,24,36,100);
        }
        engine.tracks[3].clips[0].set_loop(0,16);
        engine.tracks[3].clips[0].add_note_raw(0,0,24,30,100);
        for index in 0..8u32 {
            let (left,right)=match index%3 {
                0=>(0,16383),1=>(16383,0),_=>(8192,8192),
            };
            crate::shared_context::record(&mut engine.tracks[3].clips[0].shared_events,
                Event{tick:index*48,kind:3,
                    value:Value{on:true,a:left,b:right,c:0}});
        }
        assert!(engine.source_route_set("3 1 1 0 2 0 3"));
        let mut route=engine.source_routes[3];
        route.head_first_driver=19;route.head_second_driver=20;
        assert!(engine.source_route_set(&route.message(3)));
        engine
    }
    fn trace(mut engine:Engine,source_route:bool)->Vec<(u32,OutEvent)> {
        engine.playing=true;
        for track in [1,2,3] {
            engine.tracks[track].playing_slot=Some(if track==3&&!source_route {5}else{0});
            engine.tracks[track].pos_tick=0;
            engine.tracks[track].cycle=0;
            engine.tracks[track].clips[0].release_pass_flags();
            if track==3&&!source_route{engine.tracks[track].clips[5].release_pass_flags();}
        }
        let mut events=Vec::new();
        for tick in 0..768 {
            let mut output=Vec::new();engine.advance_block(250,&mut output);
            for event in output {
                if matches!(event,OutEvent::NoteOn{track:3,..}|OutEvent::NoteOff{track:3,..}) {
                    events.push((tick,event));
                }
            }
        }
        events
    }
    fn bake(engine:&mut Engine,request:&str)->String {
        let preview=engine.fill_preview(request);
        assert!(!preview.starts_with("error:"),"{preview}");
        let mut events=Vec::new();
        let command=format!("clipfill 3 5 {} {request} {} {} own",
            engine.fill_target("3_5"),preview.split('|').next().unwrap(),
            Settings::comp().wire());
        apply_batch(engine,&command,&mut events);command
    }
    #[test]
    fn one_bar_recorded_xy_bakes_exact_native_onsets_and_gates() {
        let mut live=setup_head_motion();
        let original=trace(setup_head_motion(),true);
        assert!(!original.is_empty());
        let before=live.undo_snapshot();
        assert!(live.fill_preview("3_0_0_0_1_4").contains("|"));
        assert_eq!(live.undo_snapshot(),before,"preview cannot alter a recorded take");
        let mut output=Vec::new();
        apply_batch(&mut live,"usnap 171",&mut output);
        bake(&mut live,"3_0_0_0_1_4");
        apply_batch(&mut live,"ucommit 171",&mut output);
        assert!(live.part_result.starts_with("Filled"),"{}",live.part_result);
        assert!(!live.source_routes[3].enabled,"Own clip takes over after Bake");
        assert_eq!(live.tracks[3].clips[5].notes.len(),11);
        assert!(live.tracks[3].clips[5].notes.iter().all(|note|note.input_key==InputKey::new(0,1)));
        // Recreate playback from saved contents to guarantee a fresh 96 PPQN
        // clock; the "false" selection chooses the baked actor's slot.
        let mut replay=setup_head_motion();
        replay.tracks[3].clips[5]=live.tracks[3].clips[5].clone();
        replay.source_routes[3]=Default::default();
        assert_eq!(trace(replay,false),original,
            "baked ordinary clip uses the same NoteOn/NoteOff schedule");
        apply_batch(&mut live,"uswap 171 172",&mut output);
        assert_eq!(live.undo_snapshot(),before);
    }
    #[test]
    fn seeded_spray_matches_baked_note_and_gate_trace_including_reassigned_axes() {
        let request="3_0_0_0_1_4";
        let setup=|seed:u8| {
            let mut engine=setup_head_motion();
            let route=&mut engine.source_routes[3];
            route.head_spray=1;
            route.head_seed=seed;
            route.head_first_driver=20;
            route.head_second_driver=19;
            engine
        };
        let mut traces=Vec::new();
        for seed in [0,37,127] {
            let mut live=setup(seed);
            let original=trace(setup(seed),true);
            assert!(!original.is_empty());
            let preview=live.fill_preview(request);
            assert_eq!(live.fill_preview(request),preview);
            let pitch_before=live.tracks[1].clips[0].notes.clone();
            bake(&mut live,request);
            assert!(live.part_result.starts_with("Filled"),"{}",live.part_result);
            assert_eq!(live.tracks[1].clips[0].notes,pitch_before);
            assert_eq!(trace(live,false),original);
            traces.push(original);
        }
        assert_ne!(traces[0],traces[1]);
        assert_ne!(traces[1],traces[2]);
        let mut live=setup(37);
        let preview=live.fill_preview(request);
        let command=format!("clipfill 3 5 {} {request} {} {} own",
            live.fill_target("3_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
        live.source_routes[3].head_seed=38;
        let before=live.undo_snapshot();
        apply_batch(&mut live,&command,&mut Vec::new());
        assert!(live.part_result.contains("Source changed"));
        assert_eq!(live.undo_snapshot(),before);
    }
    #[test]
    fn bake_preserves_gates_across_loop_boundary_and_saved_gate_scale() {
        let setup=|| {
            let mut engine=setup_head_motion();
            engine.source_routes[3].head_mode=0;
            engine.tracks[2].clips[0].notes.last_mut().unwrap().gate=84;
            engine.tracks[3].clips[0].recipe=Some(crate::clip_recipe::Recipe{
                name:"Performance".into(),settings:Settings::comp(),gate:75});
            engine
        };
        let original=trace(setup(),true);
        let mut engine=setup();
        bake(&mut engine,"3_0_0_0_1_4");
        let result=&engine.tracks[3].clips[5];
        assert_eq!(result.recipe.as_ref().unwrap().gate,75);
        assert!(result.notes.iter().any(|note|note.tick==336&&note.gate==84));
        assert_eq!(trace(engine,false),original);
    }

    #[test]
    fn bake_matches_recorded_own_donor_and_answer_rhythms() {
        for answer in [false,true] {
            for amount in [0,53,100] {
                let mut engine=setup_head_motion();
                engine.swing_pct=75;
                let motion=&mut engine.tracks[3].clips[0];
                motion.notes.clear();
                motion.shared_events.clear();
                for (step,pitch,gate) in [(0,55,8),(1,58,13),(1,62,21),(3,60,5),(5,67,11),(12,63,18)] {
                    motion.add_note_raw(step,u32::from(step)*24,gate,pitch,77);
                }
                let donor=&mut engine.tracks[2].clips[0];
                donor.add_note_raw(1,24,64,36,90); // Collides with the actor after swing.
                donor.add_note_raw(2,48,64,38,90); // Other drum lane must not extend the gate.
                donor.add_note_raw(7,168,22,38,90); // Filtered even in the answer window.
                let mut route=engine.source_routes[3];
                route.rhythm_answer=answer;
                route.rhythm_amount=amount;
                route.rhythm_pitch=Some(36);
                route.head_capture=true;
                route.head_first_driver=3;
                route.head_second_driver=4;
                assert!(engine.source_route_set(&route.message(3)));
                engine.playing=true;
                for track in [1,2,3] {engine.tracks[track].playing_slot=Some(0);}
                engine.toggle_record(3);
                assert!(engine.recording);
                let mut recorded=Vec::new();
                for tick in 0..384 {
                    engine.source_position_inputs.field[0]=Some(((tick*73)%16384) as u16);
                    engine.source_position_inputs.field[1]=Some(((tick*31)%16384) as u16);
                    let mut events=Vec::new();
                    engine.advance_block(250,&mut events);
                    recorded.extend(events.into_iter().filter(|event|matches!(event,
                        OutEvent::NoteOn{track:3,..}|OutEvent::NoteOff{track:3,..})).map(|event|(tick,event)));
                }
                let captured:Vec<_>=engine.tracks[3].clips[0].shared_events.iter()
                    .filter(|event|event.kind==3).map(|event|event.tick).collect();
                if amount==0 {assert_eq!(captured,[0,34,82,130,288]);}
                if answer && amount==100 {assert_eq!(captured,[0,34,48,130,144,240,288,336]);}
                engine.toggle_record(3);
                let saved=crate::persist::serialize(&engine);
                let mut reopened=Engine::new(48000,12000);
                assert!(crate::persist::load(&mut reopened,&saved));
                assert_eq!(reopened.swing_pct,75);
                route.head_capture=false;
                route.head_first_driver=19;
                route.head_second_driver=20;
                assert!(reopened.source_route_set(&route.message(3)));
                let before=reopened.undo_snapshot();
                apply_batch(&mut reopened,"usnap 171",&mut Vec::new());
                bake(&mut reopened,"3_0_0_0_1_4");
                assert!(reopened.part_result.starts_with("Filled"),"{}",reopened.part_result);
                apply_batch(&mut reopened,"ucommit 171",&mut Vec::new());
                let baked=reopened.tracks[3].clips[5].clone();
                apply_batch(&mut reopened,"uswap 171 172",&mut Vec::new());
                assert_eq!(reopened.undo_snapshot(),before);
                let replay=trace(reopened,true);
                assert_eq!(replay.iter().filter(|(tick,_)|*tick<384).cloned().collect::<Vec<_>>(),recorded);
                let mut player=setup_head_motion();
                player.swing_pct=75;
                player.source_routes[3]=Default::default();
                player.tracks[3].clips[5]=baked;
                assert_eq!(trace(player,false),replay,"answer={answer}, amount={amount}");
            }
        }
    }
    #[test]
    fn missing_samples_stale_sources_wrong_actor_and_other_routes_fail_closed() {
        let mut engine=setup_head_motion();
        let request="3_0_0_0_1_4";
        let preview=engine.fill_preview(request);
        assert!(!preview.starts_with("error:"),"{preview}");
        let mut out=Vec::new();
        let command=format!("clipfill 3 5 {} {request} {} {} own",
            engine.fill_target("3_5"),preview.split('|').next().unwrap(),Settings::comp().wire());
        engine.tracks[3].clips[0].shared_events[1].value.a=12000;
        let before=engine.undo_snapshot();
        apply_batch(&mut engine,&command,&mut out);
        assert!(engine.part_result.contains("Source changed"));
        assert_eq!(engine.undo_snapshot(),before,"failed write does not mutate destination");
        engine.tracks[3].clips[0].shared_events.remove(1);
        assert!(engine.fill_preview(request).contains("Record one complete"));
        engine=setup_head_motion();
        assert!(engine.fill_preview("3_0_0_0_2_4").contains("matching"));
        assert!(engine.fill_preview("3_0_1_0_1_4").contains("no rotations"));
        assert!(engine.fill_preview("3_0_0_0_1_4_1_0").contains("no rotations"));
        let preview=engine.fill_preview(request);
        let signature=preview.split('|').next().unwrap();
        let other=format!("clipfill 2 5 {} {request} {signature} {} own",
            engine.fill_target("2_5"),Settings::comp().wire());
        apply_batch(&mut engine,&other,&mut out);
        assert!(engine.part_result.contains("Bake to a different clip"));
        let same=format!("clipfill 3 0 {} {request} {signature} {} own",
            engine.fill_target("3_0"),Settings::comp().wire());
        apply_batch(&mut engine,&same,&mut out);
        assert!(engine.part_result.contains("Bake to a different clip"));
        let keep=format!("clipfill 3 5 {} {request} {signature} {} keep",
            engine.fill_target("3_5"),Settings::comp().wire());
        apply_batch(&mut engine,&keep,&mut out);
        assert!(engine.part_result.contains("Own content"));
        engine.tracks[3].clips[0].shared_events[0].value.b=-1;
        assert!(engine.fill_preview(request).contains("each active head"));
        engine.source_routes[3].head_mode=0;
        assert!(!engine.fill_preview(request).starts_with("error:"),"inactive head needs no coordinate");
        engine.source_routes[3].head_first_driver=0;
        assert!(engine.fill_preview(request).contains("each active head"),"unrecorded clock phase is ambiguous");
        engine=setup_head_motion();
        engine.source_routes[3].duck_depth=50;
        assert!(engine.fill_preview(request).contains("Turn off velocity ducking"));
        engine.source_routes[3].duck_depth=0;
        engine.recording=true;
        bake(&mut engine,request);
        assert!(engine.part_result.contains("recording"));
    }

    #[test]
    fn answer_needs_xy_for_the_actor_attacks_and_keeps_shared_context() {
        let mut engine=setup_head_motion();
        let request="3_0_0_0_1_4";
        engine.source_routes[3].rhythm_answer=true;
        engine.tracks[3].clips[0].add_note_raw(1,24,12,61,84);
        assert!(engine.fill_preview(request).contains("Record one complete"));
        let shared=Event{tick:24,kind:1,value:Value{on:false,a:0,b:0,c:0}};
        let motion=&mut engine.tracks[3].clips[0];
        crate::shared_context::record(&mut motion.shared_events,shared);
        crate::shared_context::record(&mut motion.shared_events,
            Event{tick:24,kind:3,value:Value{on:true,a:4000,b:8000,c:0}});
        let command=bake(&mut engine,request);
        assert!(engine.part_result.starts_with("Filled"));
        assert_eq!(engine.tracks[3].clips[5].shared_events,[shared]);
        let mut reopened=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut reopened,&crate::persist::serialize(&engine)));
        assert_eq!(reopened.tracks[3].clips[5].recipe.as_ref().unwrap().name,crate::clip_fill::RECORDED_XY_RECIPE);
        assert_eq!(reopened.tracks[3].clips[5].shared_events,[shared]);

        // Reuse the preview after editing only the actor's gate.
        reopened.tracks[3].clips[5]=Clip::new();
        reopened.source_routes[3]=setup_head_motion().source_routes[3];
        reopened.source_routes[3].rhythm_answer=true;
        reopened.tracks[3].clips[0].notes[0].gate+=1;
        let before=reopened.undo_snapshot();
        apply_batch(&mut reopened,&command,&mut Vec::new());
        assert!(reopened.part_result.contains("Source changed"));
        assert_eq!(reopened.undo_snapshot(),before);
        reopened.humanize.gate=10;
        reopened.humanize.followers=1<<3;
        assert!(reopened.fill_preview(request).contains("Humanize"));
        reopened.humanize=Default::default();
        reopened.tracks[3].clips[0].set_trig_prob(0,0,None,50);
        assert!(reopened.fill_preview(request).contains("plain actor"));
    }
}
