#[cfg(test)]
mod source_rhythm_lane_tests {
    use super::*;
    use crate::source_route::ClipRef;

    fn fixture(donor:usize)->Engine {
        let mut engine=Engine::new(48000,12000);engine.link_enabled=false;
        for track in [donor,3] {
            engine.tracks[track].playing_slot=Some(0);
            engine.tracks[track].clips[0].set_loop(0,16);
        }
        for (step,pitch,gate) in [(0,36,24),(0,38,96),(2,42,6),(4,38,48),(8,36,24)] {
            engine.tracks[donor].clips[0].add_note_raw(step,step as u32*TICKS_PER_STEP,gate,pitch,100);
        }
        for (step,pitch) in [(0,60),(8,64)] {
            engine.tracks[3].clips[0].add_note_raw(step,step as u32*TICKS_PER_STEP,12,pitch,81);
        }
        engine.tracks[3].clips[0].notes[0].pressure=vec![(3,77)];
        assert!(engine.source_route_set(&format!("3 1 -1 -1 {donor} 0 0")));
        engine.play();engine
    }
    fn choose(engine:&mut Engine,pitch:Option<u8>) {
        let mut route=engine.source_routes[3];route.rhythm_pitch=pitch;
        assert!(engine.source_route_set(&route.message(3)));
    }
    fn tick(engine:&mut Engine)->Vec<OutEvent> {
        let mut output=Vec::new();engine.service_tick(&mut output);output
    }
    fn pitches(output:&[OutEvent])->Vec<u8> {
        output.iter().filter_map(|event|match event {OutEvent::NoteOn{track:3,pitch,vel}=>{assert_eq!(*vel,81);Some(*pitch)},_=>None}).collect()
    }
    fn balance(output:&[OutEvent],held:&mut [i32;128]) {
        for event in output {match event {
            OutEvent::NoteOn{track:3,pitch,..}=>held[*pitch as usize]+=1,
            OutEvent::NoteOff{track:3,pitch}=>{held[*pitch as usize]-=1;assert!(held[*pitch as usize]>=0);},
            _=>{},
        }}
    }

    #[test]
    fn rhythm_lane_filters_mixed_drums_without_consuming_rejected_pitch_groups() {
        for donor in [0,4] {
            for (pitch,expected) in [
                (None,vec![(0,60),(48,64),(96,60),(192,64)]),
                (Some(36),vec![(0,60),(192,64)]),
                (Some(38),vec![(0,60),(96,64)]),
                (Some(42),vec![(48,60)]),
                (Some(127),vec![]),
            ] {
                let mut engine=fixture(donor);choose(&mut engine,pitch);
                let mut actual=Vec::new();let mut held=[0;128];
                for position in 0..384 {
                    let output=tick(&mut engine);
                    actual.extend(pitches(&output).into_iter().map(|pitch|(position,pitch)));
                    balance(&output,&mut held);
                }
                let mut output=Vec::new();engine.stop(&mut output);balance(&output,&mut held);
                assert_eq!(actual,expected);assert_eq!(held,[0;128]);
            }
        }
    }

    #[test]
    fn rhythm_lane_gate_and_pressure_follow_only_matching_note_owners() {
        let mut engine=fixture(4);choose(&mut engine,Some(36));
        // Two kick voices at one onset still donate once, using their longest
        // gate. The simultaneous 96-tick snare must not extend that gate.
        engine.tracks[4].clips[0].add_note_raw(0,0,48,36,80);
        assert_eq!(pitches(&tick(&mut engine)),vec![60]);
        for position in 1..=48 {
            let output=tick(&mut engine);
            assert_eq!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}),position==48);
            if position==3 {assert!(output.contains(&OutEvent::PolyPressure{track:3,pitch:60,value:77}));}
        }
    }

    #[test]
    fn rhythm_lane_live_switch_preserves_existing_gate_and_pitch_sequence() {
        let mut engine=fixture(4);choose(&mut engine,Some(36));
        assert_eq!(pitches(&tick(&mut engine)),vec![60]);
        choose(&mut engine,Some(38));
        for position in 1..=96 {
            let output=tick(&mut engine);
            assert_eq!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}),position==24);
            assert_eq!(pitches(&output),if position==96 {vec![64]}else{vec![]});
        }
    }

    #[test]
    fn rhythm_lane_respects_probability_zero_velocity_and_suppression() {
        let mut engine=fixture(4);choose(&mut engine,Some(36));
        engine.tracks[4].clips[0].trigs.push(crate::clip::Trig{step:0,lane:Some(36),props:crate::clip::TrigProps{prob:0,..crate::clip::TrigProps::DEFAULT}});
        engine.tracks[4].clips[0].add_note_raw(1,24,12,36,0);
        engine.tracks[4].clips[0].add_note_raw(2,48,12,36,100);
        engine.tracks[4].clips[0].notes.last_mut().unwrap().suppress=true;
        for position in 0..=192 {
            assert_eq!(pitches(&tick(&mut engine)),if position==192 {vec![60]}else{vec![]});
        }
    }

    #[test]
    fn rhythm_lane_uses_raw_note_numbers_and_the_existing_swung_scaled_clock() {
        for wanted in [0,127] {
            for (num,den) in [(1,1),(2,1),(1,2)] {
                let mut engine=fixture(0);choose(&mut engine,Some(wanted));engine.swing_pct=67;
                let clip=&mut engine.tracks[0].clips[0];clip.notes.clear();clip.transpose=12;
                clip.add_note_raw(1,24,24,wanted,100);clip.add_note_raw(9,216,24,wanted,100);
                clip.scale_num=num;clip.scale_den=den;
                engine.tracks[3].clips[0].scale_num=den;engine.tracks[3].clips[0].scale_den=num;
                let mut held=[0;128];let mut attacks=0;
                for _ in 0..768 {
                    let output=tick(&mut engine);
                    let donor=output.iter().filter(|event|matches!(event,OutEvent::NoteOn{track:0,..})).count();
                    let own=pitches(&output).len();assert_eq!(own,donor);attacks+=own;
                    assert!(engine.gates.iter().filter(|gate|gate.track==3).all(|gate|gate.clock_track==0));
                    balance(&output,&mut held);
                }
                assert!(attacks>0);let mut output=Vec::new();engine.stop(&mut output);balance(&output,&mut held);
                assert_eq!(held,[0;128]);
            }
        }
    }

    #[test]
    fn rhythm_lane_persists_undo_and_legacy_routes_and_rejects_invalid_edits_atomically() {
        let mut engine=fixture(4);let legacy=engine.source_routes[3].message(3);
        assert_eq!(legacy.split_whitespace().count(),19);
        engine.stop(&mut Vec::new());let before=engine.undo_snapshot();
        for expression_fit in [false,true] {for instrument_fit in [false,true] {
            engine.source_routes[3].expression_fit=expression_fit;
            engine.source_routes[3].instrument_fit=instrument_fit;choose(&mut engine,Some(38));
            let saved=crate::persist::serialize(&engine);let route=engine.source_routes[3];
            let mut restored=Engine::new(48000,12000);assert!(crate::persist::load(&mut restored,&saved));
            assert_eq!(restored.source_routes[3],route);
            let message=route.message(3);assert_eq!(message.split_whitespace().count(),22);
            let prefix=message.rsplit_once(' ').unwrap().0;
            for suffix in ["-2","128","1.5","36 101"] {
                assert!(!engine.source_route_set(&format!("{prefix} {suffix}")));assert_eq!(engine.source_routes[3],route);
            }
            assert!(engine.source_preview(3).unwrap().contains("\"rhythm_pitch\":38"));
            assert!(engine.source_diagnostics().contains("\"rhythm_pitch\":38"));
        }}
        assert!(engine.undo_restore(&before));assert_eq!(engine.source_routes[3].rhythm_pitch,None);
        let mut restored=Engine::new(48000,12000);
        for suffix in [""," 0"," 1"," 0 1"," 1 1"," 1 1 -1"] {
            assert!(restored.source_route_set(&(legacy.clone()+suffix)));
            assert_eq!(restored.source_routes[3].rhythm_pitch,None);
        }
    }

    #[test]
    fn rhythm_lane_generator_and_authored_notes_share_the_same_filter() {
        let mut engine=fixture(1);choose(&mut engine,Some(60));
        let clip=&mut engine.tracks[1].clips[0];clip.notes.clear();
        clip.generator=Some(crate::generator::Config{style:4,complexity:127,intensity:64,seed:31,end:384,..Default::default()});
        let wanted=clip.generator.unwrap().note(0).unwrap().pitch;
        clip.add_note_raw(0,0,100,127,100);choose(&mut engine,Some(wanted));
        let mut attacks=0;
        for _ in 0..384 {
            let output=tick(&mut engine);
            let matching=output.iter().any(|event|matches!(event,OutEvent::NoteOn{track:1,pitch,..} if *pitch==wanted));
            let actual=pitches(&output);assert_eq!(!actual.is_empty(),matching);assert!(actual.len()<=1);attacks+=actual.len();
        }
        assert!(attacks>0);
    }

    #[test]
    fn rhythm_lane_recording_and_source_loss_keep_existing_safety_rules() {
        let mut engine=fixture(4);choose(&mut engine,Some(36));
        let output=tick(&mut engine);assert_eq!(pitches(&output),vec![60]);
        engine.tracks[4].muted=true;
        for _ in 0..100 {assert!(pitches(&tick(&mut engine)).is_empty());}
        assert!(engine.gates.iter().all(|gate|gate.track!=3));
        engine.tracks[4].muted=false;engine.tracks[4].playing_slot=None;
        for _ in 0..100 {assert!(pitches(&tick(&mut engine)).is_empty());}
        engine.stop(&mut Vec::new());engine.play();engine.recording=true;engine.rec_track=3;
        assert_eq!(pitches(&tick(&mut engine)),vec![60]);
        assert!(engine.gates.iter().filter(|gate|gate.track==3).all(|gate|gate.clock_track==3));
        assert_eq!(engine.source_routes[3].rhythm,Some(ClipRef{track:4,slot:0}));
        assert_eq!(engine.source_routes[3].rhythm_pitch,Some(36));
    }

    #[test]
    fn rhythm_lane_two_receivers_reload_and_replay_independently_across_block_sizes() {
        let mut engine=fixture(4);choose(&mut engine,Some(36));
        engine.tracks[1].clips[0].set_loop(0,16);
        engine.tracks[1].clips[0].add_note_raw(0,0,12,72,94);
        engine.tracks[1].playing_slot=Some(0);
        let mut route=engine.source_routes[3];route.rhythm_pitch=Some(38);
        assert!(engine.source_route_set(&route.message(1)));
        engine.stop(&mut Vec::new());let saved=crate::persist::serialize(&engine);
        let mut expected=None;
        for block in [32,128,1024] {
            let mut restored=Engine::new(48000,12000);
            assert!(crate::persist::load(&mut restored,&saved));restored.play();
            let mut output=Vec::new();let mut remaining=96000;
            while remaining>0 {let frames=remaining.min(block);restored.advance_block(frames,&mut output);remaining-=frames;}
            restored.stop(&mut output);
            let trace:Vec<_>=output.into_iter().filter(|event|matches!(event,OutEvent::NoteOn{track:1|3,..}|OutEvent::NoteOff{track:1|3,..})).collect();
            assert_eq!(trace.iter().filter(|event|matches!(event,OutEvent::NoteOn{track:1,..})).count(),2);
            assert_eq!(trace.iter().filter(|event|matches!(event,OutEvent::NoteOn{track:3,..})).count(),2);
            if let Some(expected)=&expected {assert_eq!(&trace,expected);}else{expected=Some(trace);}
        }
    }
}

#[cfg(test)]
mod velocity_duck_tests {
    use super::*;
    use crate::source_route::{ClipRef,Route};

    fn fixture(donor:usize,depth:u8)->Engine {
        let mut engine=Engine::new(48000,12000);
        for track in [3,donor] {
            engine.tracks[track].playing_slot=Some(0);
            engine.tracks[track].clips[0].set_loop(0,16);
        }
        let clip=&mut engine.tracks[3].clips[0];
        for step in 0..9 {
            clip.add_note_raw(step,u32::from(step)*TICKS_PER_STEP,9,60,100);
        }
        clip.add_note_raw(0,0,32,67,80);
        let drums=&mut engine.tracks[donor].clips[0];
        for (step,pitch) in [(0,36),(1,38),(2,36),(3,42)] {
            drums.add_note_raw(step,u32::from(step)*TICKS_PER_STEP,5,pitch,94);
        }
        let route=Route{rhythm:Some(ClipRef{track:donor,slot:0}),rhythm_pitch:Some(36),duck_depth:depth,..Default::default()};
        assert!(engine.source_route_set(&route.message(3)));
        engine.play();
        engine
    }

    #[test]
    fn coincident_hits_recovery_and_retrigger_preserve_the_actors_per_note_gates() {
        for donor in [1,4] {
            let mut original=fixture(donor,0);
            let mut ducked=fixture(donor,60);
            let mut actual=Vec::new();
            for position in 0..210 {
                let mut dry=Vec::new();
                let mut wet=vec![OutEvent::NoteOn{track:3,pitch:99,vel:99}];
                original.service_tick(&mut dry);
                ducked.service_tick(&mut wet);
                assert_eq!(wet.remove(0),OutEvent::NoteOn{track:3,pitch:99,vel:99},
                    "events from earlier in the audio block must be untouched");
                for (raw,changed) in dry.iter().zip(wet.iter_mut()) {
                    if let (OutEvent::NoteOn{track:3,vel:before,..},OutEvent::NoteOn{track:3,pitch,vel:after})=(raw,changed) {
                        actual.push((position,*pitch,*after));
                        *after=*before;
                    }
                }
                assert_eq!(dry,wet,"only velocities on the destination may differ at {position}");
            }
            assert_eq!(actual,vec![(0,60,40),(0,67,32),(24,60,55),(48,60,40),
                (72,60,55),(96,60,70),(120,60,85),(144,60,100),(168,60,100),(192,60,100)]);
        }
    }

    #[test]
    fn mute_bypass_and_relaunch_clear_the_previous_hit_and_full_depth_remains_a_note_on() {
        let mut engine=fixture(1,100);
        let velocity=|engine:&mut Engine| {
            let mut events=Vec::new();engine.service_tick(&mut events);
            events.into_iter().find_map(|event| match event {
                OutEvent::NoteOn{track:3,pitch:60,vel}=>Some(vel),_=>None,
            })
        };
        assert_eq!(velocity(&mut engine),Some(1));
        engine.tracks[1].muted=true;velocity(&mut engine);
        engine.tracks[1].muted=false;
        for _ in 2..24 {velocity(&mut engine);}
        assert_eq!(velocity(&mut engine),Some(100));
        for _ in 25..48 {velocity(&mut engine);}
        assert_eq!(velocity(&mut engine),Some(1));
        let route=engine.source_routes[3];
        assert!(engine.source_route_set(&Route{duck_depth:0,..route}.message(3)));
        assert!(engine.source_route_set(&route.message(3)));
        for _ in 49..72 {velocity(&mut engine);}
        assert_eq!(velocity(&mut engine),Some(100));
        engine.stop(&mut Vec::new());
        engine.tracks[1].clips[0].notes.clear();engine.play();
        assert_eq!(velocity(&mut engine),Some(100));

        // A kick on the last sixteenth would still be recovering on the downbeat.
        for relaunch in [false,true] {
            let mut engine=fixture(1,100);
            let drums=&mut engine.tracks[1].clips[0];
            drums.notes.retain(|note|note.pitch!=36);
            drums.add_note_raw(15,15*TICKS_PER_STEP,5,36,94);
            for _ in 0..crate::TICKS_PER_BAR {velocity(&mut engine);}
            if relaunch {engine.launch_clip(1,0);}
            assert_eq!(velocity(&mut engine),Some(if relaunch {100} else {25}));
        }
    }

    #[test]
    fn rejected_donor_hits_and_other_slots_cannot_start_a_duck() {
        for wrong_slot in [false,true] {
            let mut engine=fixture(1,100);
            if wrong_slot {
                engine.tracks[1].clips[1]=engine.tracks[1].clips[0].clone();
                engine.tracks[1].playing_slot=Some(1);
            } else {
                for note in &mut engine.tracks[1].clips[0].notes {note.suppress=true;}
            }
            let mut out=Vec::new();engine.service_tick(&mut out);
            assert!(out.contains(&OutEvent::NoteOn{track:3,pitch:60,vel:100}));
        }
    }

    #[test]
    fn recorded_euclidean_bass_can_duck_a_recorded_generator_on_its_own_rhythm() {
        use crate::generator::Config;
        let mut engine=fixture(1,60);
        // One bass pulse in four sixteenths, with the same raw pitch as kick 36.
        engine.tracks[1].clips[0].notes.clear();
        engine.tracks[1].clips[0].generator=Some(Config{style:20,euclidean:[1,4,0,0],..Default::default()});
        engine.tracks[3].clips[0].notes.clear();
        // Offbeat Comp attacks arrive halfway through each quarter-note recovery.
        engine.tracks[3].clips[0].generator=Some(Config{style:1,complexity:0,..Default::default()});
        let mut actual=Vec::new();
        for tick in 0..384 {
            let mut out=Vec::new();engine.service_tick(&mut out);
            actual.extend(out.iter().filter_map(|event|match event {
                OutEvent::NoteOn{track:3,vel,..}=>Some((tick,*vel)),_=>None,
            }));
        }
        assert_eq!(actual,vec![(48,64),(144,73),(240,62),(336,70)]);
    }

    #[test]
    fn duck_route_storage_undo_and_validation_share_the_existing_source_contract() {
        let mut engine=fixture(1,0);
        let legacy=engine.source_routes[3];let before=legacy.message(3);
        let wet=Route{duck_depth:67,duck_release:4,..legacy};
        let wire=wet.message(3);
        assert_eq!(wire.split_whitespace().count(),37);
        assert!(wet.has_independent_sources(3,0));
        assert!(!legacy.has_independent_sources(3,0));
        assert!(Route{rhythm:Some(ClipRef{track:3,slot:1}),..wet}.duck_source(3).is_none());
        let mut out=Vec::new();
        crate::command::apply_batch(&mut engine,"usnap 166",&mut out);
        assert!(engine.source_route_set(&wire));
        let prefix=wire.rsplitn(3,' ').last().unwrap();
        for suffix in ["22","101 1","10 -1","2 5","-1 2"] {
            assert!(!engine.source_route_set(&format!("{prefix} {suffix}")));
            assert_eq!(engine.source_routes[3],wet);
        }
        let data=crate::persist::serialize(&engine);
        let mut replay=Engine::new(48000,12000);assert!(crate::persist::load(&mut replay,&data));
        assert_eq!(replay.source_routes[3],wet);assert_eq!(replay.source_duck_targets,1<<3);
        assert_eq!(replay.source_duck_remaining,[0;NUM_TRACKS]);
        crate::command::apply_batch(&mut engine,"ucommit 166;uswap 166 167",&mut out);
        assert_eq!(engine.source_routes[3].message(3),before);
        assert_eq!(engine.source_duck_targets,0);
    }

    #[test]
    fn preview_separates_kicks_own_notes_and_actual_velocity_changes_in_both_track_orders() {
        for donor in [1,4] {
            let mut engine=fixture(donor,60);
            // The second kick falls in a rest. The following note is already at MIDI's minimum.
            let notes=&mut engine.tracks[3].clips[0].notes;
            notes.retain(|note|note.tick!=48);
            notes.iter_mut().find(|note|note.tick==72).unwrap().vel=1;
            for _ in 0..=96 {engine.service_tick(&mut Vec::new());}
            let preview=engine.source_preview(3).unwrap();
            assert!(preview.contains(r#""rhythm_feedback":{"step":4,"hits":5,"notes":27,"softened":19}"#),"{preview}");
            assert_eq!(engine.source_preview(3).unwrap(),preview);
            assert!(!engine.source_preview(donor).unwrap().contains("rhythm_feedback"));
            engine.tracks[donor].muted=true;
            for _ in 97..=crate::TICKS_PER_BAR {engine.service_tick(&mut Vec::new());}
            assert!(engine.source_preview(3).unwrap().contains(r#""step":0,"hits":0,"notes":1,"softened":0"#));
            engine.stop(&mut Vec::new());
            assert!(engine.source_preview(3).unwrap().contains(r#""step":-1,"hits":0,"notes":0,"softened":0"#));
        }
    }

    #[test]
    fn preview_follows_weave_decisions_without_requiring_duck_and_resets_on_route_changes() {
        let mut engine=fixture(4,0);
        let route=Route{enabled:true,..engine.source_routes[3]};
        assert!(engine.source_route_set(&route.message(3)));
        for _ in 0..=48 {engine.service_tick(&mut Vec::new());}
        assert!(engine.source_preview(3).unwrap().contains(r#""step":2,"hits":5,"notes":5,"softened":0"#));
        let own=Route{rhythm_amount:0,..route};
        assert!(engine.source_route_set(&own.message(3)));
        for _ in 49..=72 {engine.service_tick(&mut Vec::new());}
        assert!(engine.source_preview(3).unwrap().contains(r#""step":3,"hits":0,"notes":8,"softened":0"#));
        let saved=crate::persist::serialize(&engine);
        let mut restored=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut restored,&saved));
        assert!(restored.source_preview(3).unwrap().contains(r#""hits":0,"notes":0,"softened":0"#));
        assert!(engine.source_route_set(&Route::default().message(3)));
        assert!(!engine.source_preview(3).unwrap().contains("rhythm_feedback"));
    }
}
