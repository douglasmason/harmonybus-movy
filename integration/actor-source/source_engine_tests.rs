#[cfg(test)]
mod source_routing_tests {
    use super::*;
    fn setup() -> Engine {
        let mut engine=Engine::new(48000,12000);
        engine.playing=true;
        for track in 0..4 {
            engine.tracks[track].playing_slot=Some(0);
            engine.tracks[track].clips[0].set_loop(0,16);
        }
        engine.tracks[1].clips[0].add_note_raw(0,0,48,60,100);
        engine.tracks[1].clips[0].add_note_raw(0,0,48,64,80);
        engine.tracks[1].clips[0].add_note_raw(8,192,48,67,90);
        engine.tracks[2].clips[0].add_note_raw(0,0,24,36,100);
        engine.tracks[2].clips[0].add_note_raw(4,96,24,36,100);
        engine.tracks[3].clips[0].add_note_raw(0,0,24,30,100);
        assert!(engine.source_route_set("3 1 1 0 2 0 0"));
        engine
    }
    fn tick(engine:&mut Engine)->Vec<OutEvent> {
        let mut output=Vec::new();engine.advance_block(250,&mut output);output
    }
    fn ons(output:&[OutEvent])->Vec<u8> {
        output.iter().filter_map(|event|match event {OutEvent::NoteOn{track:3,pitch,..}=>Some(*pitch),_=>None}).collect()
    }
    #[test]
    fn destination_context_and_automation_precede_borrowed_attack() {
        let mut engine=setup();
        engine.tracks[3].lane_assigned[0]=true;
        engine.tracks[3].clips[0].locks.push(crate::clip::Lock{lane:0,step:0,val:87});
        engine.tracks[3].clips[0].grid_gates.push(crate::grid::Gate{start:0,end:24,lane:0});
        engine.tracks[3].clips[0].shared_events.push(crate::shared_context::Event{
            tick:0,kind:1,value:crate::shared_context::Value{on:true,a:1,b:0,c:0}});
        let output=tick(&mut engine);
        let attack=output.iter().position(|event|matches!(event,OutEvent::NoteOn{track:3,..})).unwrap();
        for control in [
            output.iter().position(|event|matches!(event,OutEvent::Cc{track:3,lane:0,val:87})),
            output.iter().position(|event|matches!(event,OutEvent::GridMask{track:3,mask:1})),
            output.iter().position(|event|matches!(event,OutEvent::SharedContext{track:3,kind:1,..})),
        ] {assert!(control.is_some_and(|position|position<attack),"control must precede attack: {output:?}");}
        assert_eq!(output.iter().filter(|event|matches!(event,OutEvent::SharedContext{track:3,kind:1,..})).count(),1);
    }
    #[test]
    fn sequential_chords_rests_and_gates_use_real_scheduler() {
        let mut engine=setup();
        assert_eq!(ons(&tick(&mut engine)),vec![60,64]);
        for position in 1..=96 {
            let output=tick(&mut engine);
            if position==24 {
                assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}));
                assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:64}));
            }
            assert_eq!(ons(&output),if position==96 {vec![67]} else {vec![]});
        }
        assert_eq!(engine.tracks[3].clips[0].notes[0].pitch,30);
        assert!(!engine.tracks[1].clips[0].notes[2].fired);
    }
    #[test]
    fn rhythm_clock_owns_gates_independent_of_actor_speed() {
        let mut engine=setup();
        engine.tracks[2].clips[0].scale_num=2;
        engine.tracks[3].clips[0].scale_den=2;
        assert_eq!(ons(&tick(&mut engine)),vec![60,64]);
        for position in 1..=48 {
            let output=tick(&mut engine);
            assert_eq!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}),position==12);
            assert_eq!(ons(&output),if position==48 {vec![67]} else {vec![]});
        }
    }
    #[test]
    fn changes_keep_existing_gate_and_pressure_ownership() {
        let mut engine=setup();
        engine.tracks[3].clips[0].notes[0].pressure=vec![(2,77)];
        tick(&mut engine);
        assert!(engine.source_route_set("3 1 3 0 2 0 0"));
        for position in 1..=96 {
            let output=tick(&mut engine);
            if position==2 {assert!(output.contains(&OutEvent::PolyPressure{track:3,pitch:60,value:77}));}
            if position==24 {assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}));}
            if position==96 {assert_eq!(ons(&output),vec![30]);}
        }
        let mut output=Vec::new();engine.stop(&mut output);
        assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:30}));
        assert!(engine.gates.is_empty());
    }
    #[test]
    fn timeline_reads_source_phase_instead_of_consuming_groups() {
        let mut engine=setup();
        engine.source_route_set("3 1 1 0 2 0 1");
        engine.tracks[2].clips[0].add_note_raw(8,192,24,36,100);
        for position in 0..=192 {
            let output=tick(&mut engine);
            if position==0 || position==96 {assert_eq!(ons(&output),vec![60,64]);}
            if position==192 {assert_eq!(ons(&output),vec![67]);}
        }
    }
    #[test]
    fn three_and_four_bar_sources_keep_independent_loops() {
        let mut engine=setup();
        engine.source_route_set("3 1 1 0 2 0 1");
        engine.tracks[1].clips[0].set_loop(0,48);
        engine.tracks[2].clips[0].set_loop(0,64);
        engine.tracks[2].clips[0].notes.truncate(1);
        let mut attacks=Vec::new();
        for position in 0..=4608 {
            let output=tick(&mut engine);let pitches=ons(&output);
            if !pitches.is_empty() {attacks.push((position,pitches));}
        }
        assert_eq!(attacks,vec![(0,vec![60,64]),(1536,vec![67]),(3072,vec![67]),(4608,vec![60,64])]);
    }
    #[test]
    fn source_edits_are_visible_on_next_attack_without_cached_indices() {
        let mut engine=setup();tick(&mut engine);
        engine.tracks[1].clips[0].notes.truncate(1);
        engine.tracks[1].clips[0].notes[0].pitch=72;
        for _ in 1..96 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![72]);
    }
    #[test]
    fn stopping_rhythm_track_flushes_its_actor_gates() {
        let mut engine=setup();tick(&mut engine);
        engine.tracks[2].playing_slot=None;
        let output=tick(&mut engine);
        assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}));
        assert!(engine.gates.iter().all(|gate|gate.track!=3));
    }
    #[test]
    fn conditional_rest_does_not_consume_pitch() {
        let mut engine=setup();
        engine.tracks[2].clips[0].trigs.push(crate::clip::Trig{step:0,lane:None,props:crate::clip::TrigProps{prob:0,cond_a:1,cond_b:1,invert:false}});
        assert!(ons(&tick(&mut engine)).is_empty());
        for _ in 1..96 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![60,64]);
    }
    #[test]
    fn routes_round_trip_and_legacy_load_resets_them() {
        let mut engine=setup();let saved=crate::persist::serialize(&engine);
        let mut restored=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut restored,&saved));
        assert_eq!(restored.source_routes,engine.source_routes);
        assert!(crate::persist::load(&mut engine,"movy1\nbpm 12000\n"));
        assert!(!engine.source_routes.iter().any(|route|route.enabled));
    }
    #[test]
    fn invalid_route_is_atomic_and_cycles_reference_only_raw_material() {
        let mut engine=setup();let original=engine.source_routes;
        for message in ["16 1 0 0 0 0 0","3 1 -1 0 0 0 0","3 1 0 9 0 0 0","3 2 0 0 0 0 0","3 1 0 0 0 0 4"] {
            assert!(!engine.source_route_set(message));assert_eq!(engine.source_routes,original);
        }
        engine.source_route_set("1 1 3 0 2 0 0");
        assert_eq!(ons(&tick(&mut engine)),vec![60,64]);
    }
    #[test]
    fn pitch_relaunch_resets_sequence_but_harmony_changes_do_not() {
        let mut engine=setup();
        engine.tracks[2].clips[0].notes.truncate(1);
        tick(&mut engine);
        engine.follower_inputs[3]=crate::follower_input::InputKey::new(2,1);
        for _ in 1..384 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![67]);
        engine.tracks[1].queued_slot=Some(0);
        for _ in 385..768 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![60,64]);
    }
    #[test]
    fn recording_uses_own_material_and_preserves_source_clips() {
        let mut engine=setup();engine.recording=true;engine.rec_track=3;
        assert_eq!(ons(&tick(&mut engine)),vec![30]);
        assert_eq!(engine.tracks[1].clips[0].notes.len(),3);
    }
    #[test]
    fn source_input_key_projects_through_destination_follower() {
        let mut engine=setup();
        for note in &mut engine.tracks[1].clips[0].notes {note.input_key=crate::follower_input::InputKey::new(0,1);}
        engine.follower_inputs[3]=crate::follower_input::InputKey::new(2,1);
        assert_eq!(ons(&tick(&mut engine)),vec![62,66]);
    }
    #[test]
    fn retrigger_closes_old_woven_gate_before_same_pitch_attack() {
        let mut engine=setup();engine.tracks[1].clips[0].notes.truncate(1);
        engine.tracks[2].clips[0].notes[0].gate=192;
        tick(&mut engine);for _ in 1..96 {tick(&mut engine);}
        let output=tick(&mut engine);
        let off=output.iter().position(|event|*event==OutEvent::NoteOff{track:3,pitch:60}).unwrap();
        let on=output.iter().position(|event|*event==OutEvent::NoteOn{track:3,pitch:60,vel:100}).unwrap();
        assert!(off<on);
        assert_eq!(engine.gates.iter().filter(|gate|gate.track==3).count(),1);
    }
    #[test]
    fn stopped_source_is_silent_and_disabled_settings_survive_reload() {
        let mut engine=setup();engine.tracks[1].playing_slot=None;
        assert!(ons(&tick(&mut engine)).is_empty());
        engine.source_route_set("3 0 1 0 2 0 1");
        let saved=crate::persist::serialize(&engine);
        let mut restored=Engine::new(48000,12000);
        crate::persist::load(&mut restored,&saved);
        assert_eq!(engine.source_routes,restored.source_routes);
    }
    #[test]
    fn expression_donor_changes_velocity_pressure_but_not_actions_or_pitch_cursor() {
        let mut engine=setup();
        engine.tracks[0].clips[0].add_note_raw(0,0,48,90,42);
        engine.tracks[0].clips[0].notes[0].pressure=vec![(0,21),(2,77)];
        let destination_actions=Some([0;crate::recorded_actions::LANES+1]);
        let mut donor_actions=[0;crate::recorded_actions::LANES+1];donor_actions[0]=123;
        engine.tracks[3].clips[0].notes[0].actions=destination_actions;
        engine.tracks[0].clips[0].notes[0].actions=Some(donor_actions);
        assert!(engine.source_route_set("3 1 1 0 2 0 0 0 0"));
        let output=tick(&mut engine);
        for pitch in [60,64] {
            assert!(output.contains(&OutEvent::NoteOn{track:3,pitch,vel:42}));
            let attack=output.iter().position(|event|*event==OutEvent::NoteOn{track:3,pitch,vel:42}).unwrap();
            let pressure=output.iter().position(|event|*event==OutEvent::PolyPressure{track:3,pitch,value:21}).unwrap();
            assert!(attack<pressure);
            assert!(output.contains(&OutEvent::RecordedActions{track:3,pitch,actions:destination_actions}));
        }
        engine.source_route_set("3 1 1 0 2 0 0 -1 -1");
        engine.tracks[0].clips[0].notes.clear();
        engine.tracks[0].playing_slot=None;
        for position in 1..=96 {
            let output=tick(&mut engine);
            if position==2 {assert!(output.contains(&OutEvent::PolyPressure{track:3,pitch:60,value:77}));}
            if position==24 {assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}));}
            if position==96 {assert!(output.contains(&OutEvent::NoteOn{track:3,pitch:67,vel:100}));}
        }
    }
    #[test]
    fn expression_samples_independent_phase_and_wrap_without_track_order_dependency() {
        for donor in [0,4] {
            let mut engine=setup();
            engine.tracks[donor].playing_slot=Some(0);
            let clip=&mut engine.tracks[donor].clips[0];
            clip.set_clip_length(4);
            clip.scale_num=2;
            clip.add_note_raw(0,0,24,90,42);
            clip.add_note_raw(2,48,24,91,73);
            // At donor phase 46 the shared snapshot must select 42, even if
            // a lower-numbered donor advances to 48 before the rhythm attack.
            engine.tracks[donor].pos_tick=46;
            engine.source_route_set(&format!("3 1 1 0 2 0 0 {donor} 0"));
            assert!(tick(&mut engine).contains(&OutEvent::NoteOn{track:3,pitch:60,vel:42}));
            for _ in 1..96 {tick(&mut engine);}
            assert!(tick(&mut engine).contains(&OutEvent::NoteOn{track:3,pitch:67,vel:42}));
            engine.tracks[2].clips[0].add_note_raw(8,192,24,36,100);
            for _ in 97..192 {tick(&mut engine);}
            engine.tracks[donor].pos_tick=70;
            assert!(tick(&mut engine).contains(&OutEvent::NoteOn{track:3,pitch:60,vel:73}));
        }
    }
    #[test]
    fn unavailable_expression_does_not_consume_pitch_and_empty_expression_is_neutral() {
        for unavailable in 0..3 {
            let mut engine=setup();
            engine.source_route_set("3 1 1 0 2 0 0 0 0");
            match unavailable {
                0=>engine.tracks[0].muted=true,
                1=>engine.tracks[0].playing_slot=None,
                _=>engine.tracks[0].playing_slot=Some(1),
            }
            assert!(ons(&tick(&mut engine)).is_empty());
            engine.tracks[0].muted=false;engine.tracks[0].playing_slot=Some(0);
            for _ in 1..96 {tick(&mut engine);}
            let output=tick(&mut engine);
            assert_eq!(ons(&output),vec![60,64]);
            assert!(output.contains(&OutEvent::NoteOn{track:3,pitch:60,vel:100}));
        }
    }
    #[test]
    fn expression_pressure_uses_rhythm_clock_and_recording_keeps_own_path() {
        let mut engine=setup();
        engine.tracks[0].clips[0].add_note_raw(0,0,48,90,42);
        engine.tracks[0].clips[0].notes[0].pressure=vec![(4,77),(30,99)];
        engine.tracks[0].clips[0].scale_den=2;
        engine.tracks[2].clips[0].scale_num=2;
        engine.tracks[3].clips[0].scale_den=2;
        engine.source_route_set("3 1 1 0 2 0 0 0 0");
        tick(&mut engine);
        for position in 1..=20 {
            let output=tick(&mut engine);
            assert_eq!(output.contains(&OutEvent::PolyPressure{track:3,pitch:60,value:77}),position==2);
            assert_eq!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}),position==12);
            assert!(!output.contains(&OutEvent::PolyPressure{track:3,pitch:60,value:99}));
        }
        let mut engine=setup();
        engine.source_route_set("3 1 1 0 2 0 0 0 0");
        engine.recording=true;engine.rec_track=3;
        assert_eq!(ons(&tick(&mut engine)),vec![30]);
    }
    #[test]
    fn expression_routes_persist_undo_and_validate_atomically() {
        let mut engine=setup();
        engine.source_route_set("3 1 1 0 2 0 0 0 0");
        let saved=crate::persist::serialize(&engine);
        let mut restored=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut restored,&saved));
        assert_eq!(engine.source_routes,restored.source_routes);
        let original=engine.source_routes;
        for invalid in ["3 1 1 0 2 0 0 16 0","3 1 1 0 2 0 0 0 8","3 1 1 0 2 0 0 -1 0","3 1 1 0 2 0 0 0","3 1 1 0 2 0 0 0 0 0"] {
            assert!(!engine.source_route_set(invalid));assert_eq!(engine.source_routes,original);
        }
        // Loading the previous snapshot is the existing native undo mechanism.
        engine.source_route_set("3 1 1 0 2 0 0 1 0");
        assert!(crate::persist::load(&mut engine,&saved));
        assert_eq!(engine.source_routes,original);
        assert!(engine.source_route_set("3 1 1 0 2 0 0"));
        assert_eq!(engine.source_routes[3].expression,None);
    }
    #[test]
    fn source_preview_reads_real_gates_without_consuming_material() {
        let mut engine=setup();
        let cursor=engine.source_cursors[3].onset;
        let before=engine.source_preview(3).unwrap();
        assert!(before.contains("\"notes\":[]"));
        assert!(before.contains("\"track\":1,\"slot\":0,\"active\":true"));
        assert_eq!(engine.source_cursors[3].onset,cursor);
        assert!(engine.source_preview(NUM_TRACKS).is_none());
        assert!(engine.source_preview(usize::MAX).is_none());
        let output=tick(&mut engine);
        assert_eq!(ons(&output),vec![60,64]);
        let cursor=engine.source_cursors[3].onset;
        for _ in 0..10 {
            let snapshot=engine.source_preview(3).unwrap();
            assert!(snapshot.contains("\"notes\":[60,64]"),"{snapshot}");
            assert_eq!(engine.source_cursors[3].onset,cursor);
        }
        engine.tracks[1].muted=true;
        let snapshot=engine.source_preview(3).unwrap();
        assert!(snapshot.contains("\"track\":1,\"slot\":0,\"active\":false"));
        assert!(snapshot.contains("\"notes\":[60,64]"),"source mute does not invent early releases");
        engine.stop(&mut Vec::new());
        let snapshot=engine.source_preview(3).unwrap();
        assert!(snapshot.contains("\"playing\":false"));
        assert!(snapshot.contains("\"notes\":[]"));
    }
    #[test]
    #[ignore = "isolated release-mode timing measurement, not a hardware audio assertion"]
    fn source_routing_benchmark() {
        use std::time::Instant;
        for (enabled,alignment,expression_fit,amount,spray,duck) in [
            (false,0,false,100,0,0),(true,0,false,100,0,0),(true,1,false,100,0,0),
            (true,2,false,100,0,0),(true,0,true,100,0,0),(true,0,false,50,0,0),
            (true,0,false,0,0,0),(true,3,false,100,0,0),(true,3,false,100,8,0),(false,0,false,100,0,60),
        ] {
            let mut engine=setup();engine.source_route_set(&format!("3 {} 1 0 2 0 {alignment}",enabled as u8));
            let mut route=engine.source_routes[3];
            route.rhythm_amount=amount;route.duck_depth=duck;
            route.head_spray=spray;
            if expression_fit {route.expression=Some(crate::source_route::ClipRef{track:1,slot:0});route.expression_fit=true;}
            engine.source_route_set(&route.message(3));
            let mut output=Vec::with_capacity(4096);
            let started=Instant::now();let mut count=0usize;
            for _ in 0..100_000 {engine.advance_block(250,&mut output);count+=output.len();output.clear();}
            println!("source-routing enabled={enabled} alignment={alignment} expression_fit={expression_fit} amount={amount} spray={spray} duck={duck} ticks=100000 events={count} elapsed_us={}",started.elapsed().as_micros());
        }
    }

}

#[cfg(test)]
mod source_fit_window_tests {
    use super::*;
    use crate::source_route::{Alignment, fitted_phase};
    fn setup(actor:usize, donor:usize)->Engine {
        let mut engine=Engine::new(48000,12000);engine.playing=true;
        for track in [actor,donor,2] {
            engine.tracks[track].playing_slot=Some(0);
            engine.tracks[track].clips[0].set_loop(0,16);
        }
        engine.tracks[actor].clips[0].add_note_raw(0,0,24,30,90);
        engine.tracks[donor].clips[0].set_loop(0,32);
        for index in 0..4 {
            engine.tracks[donor].clips[0].add_note_raw(index*8,u32::from(index)*192,48,60+index as u8,70);
            engine.tracks[2].clips[0].add_note_raw(index*4,u32::from(index)*96,24,36,100);
        }
        assert!(engine.source_route_set(&format!("{actor} 1 {donor} 0 2 0 2")));
        engine
    }
    fn tick(engine:&mut Engine)->Vec<OutEvent> {
        let mut output=Vec::new();engine.advance_block(250,&mut output);output
    }
    fn pitches(output:&[OutEvent],actor:usize)->Vec<u8> {
        output.iter().filter_map(|event|match event {
            OutEvent::NoteOn{track,pitch,..} if *track as usize==actor=>Some(*pitch),_=>None}).collect()
    }
    #[test]
    fn fitted_pitch_uses_actor_window_across_track_order_and_donor_speed() {
        for (actor,donor) in [(3,1),(0,4)] {
            for (numerator,denominator) in [(1,1),(4,1),(1,4)] {
                let mut engine=setup(actor,donor);
                engine.tracks[donor].clips[0].scale_num=numerator;
                engine.tracks[donor].clips[0].scale_den=denominator;
                let mut attacks=Vec::new();let mut releases=0;
                for position in 0..=768 {
                    let output=tick(&mut engine);
                    let notes=pitches(&output,actor);
                    if !notes.is_empty(){attacks.push((position,notes));}
                    releases+=output.iter().filter(|event|matches!(event,OutEvent::NoteOff{track,..} if *track as usize==actor)).count();
                }
                assert_eq!(attacks,(0..=8).map(|index|(index*96,vec![60+(index%4) as u8])).collect::<Vec<_>>());
                assert_eq!(releases,8);
            }
        }
    }
    #[test]
    fn actor_speed_changes_fitted_phase_but_rhythm_clock_retains_gates() {
        let mut engine=setup(3,1);engine.tracks[3].clips[0].scale_den=2;
        let mut attacks=Vec::new();let mut releases=Vec::new();
        for position in 0..=768 {
            let output=tick(&mut engine);
            let notes=pitches(&output,3);if !notes.is_empty(){attacks.push(notes);}
            if output.iter().any(|event|matches!(event,OutEvent::NoteOff{track:3,..})){releases.push(position);}
        }
        assert_eq!(attacks,vec![vec![60],vec![60],vec![61],vec![61],vec![62],vec![62],vec![63],vec![63],vec![60]]);
        assert_eq!(releases,(0..8).map(|index|index*96+24).collect::<Vec<_>>());
    }
    #[test]
    fn nonzero_loop_bounds_floor_and_wrap_without_rounding_outside_window() {
        assert_eq!(fitted_phase(240,240,384,480,1152),480);
        assert_eq!(fitted_phase(336,240,384,480,1152),768);
        assert_eq!(fitted_phase(623,240,384,480,1152),1629);
        assert_eq!(fitted_phase(624,240,384,480,1152),480);
        assert_eq!(fitted_phase(2,0,7,5,3),5);
        assert_eq!(fitted_phase(6,0,7,5,3),7);
        assert_eq!(fitted_phase(u32::MAX-1,0,u32::MAX,0,u32::MAX),u32::MAX-1);
        let mut engine=setup(3,1);
        engine.tracks[3].clips[0].set_loop(16,16);engine.tracks[3].pos_tick=384;
        engine.tracks[1].clips[0].set_loop(16,32);engine.tracks[1].pos_tick=384;
        // Source's first in-window group is 62; clipped-out notes cannot leak in.
        assert_eq!(pitches(&tick(&mut engine),3),vec![62]);
        for _ in 1..96 {tick(&mut engine);}
        assert_eq!(pitches(&tick(&mut engine),3),vec![63]);
    }
    #[test]
    fn rests_do_not_freeze_fit_phase_and_chords_remain_grouped() {
        let mut engine=setup(3,1);
        engine.tracks[1].clips[0].add_note_raw(8,192,48,65,80);
        engine.tracks[2].clips[0].trigs.push(crate::clip::Trig{step:0,lane:None,props:crate::clip::TrigProps{prob:0,cond_a:1,cond_b:1,invert:false}});
        assert!(pitches(&tick(&mut engine),3).is_empty());
        for _ in 1..96 {tick(&mut engine);}
        assert_eq!(pitches(&tick(&mut engine),3),vec![61,65]);
    }
    #[test]
    fn source_loss_and_alignment_change_keep_existing_release_and_pressure_owners() {
        let mut engine=setup(3,1);
        engine.tracks[3].clips[0].notes[0].pressure=vec![(2,77)];
        assert_eq!(pitches(&tick(&mut engine),3),vec![60]);
        engine.tracks[1].muted=true;
        for position in 1..=96 {
            let output=tick(&mut engine);
            if position==2 {assert!(output.contains(&OutEvent::PolyPressure{track:3,pitch:60,value:77}));}
            if position==24 {assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:60}));}
            assert!(pitches(&output,3).is_empty());
        }
        engine.tracks[1].muted=false;
        engine.source_route_set("3 1 1 0 2 0 0");
        for _ in 97..192 {tick(&mut engine);}
        assert_eq!(pitches(&tick(&mut engine),3),vec![60],"Sequential restarts at its first group");
        engine.source_route_set("3 1 1 0 2 0 2");
        for _ in 193..288 {tick(&mut engine);}
        assert_eq!(pitches(&tick(&mut engine),3),vec![63]);
        let mut output=Vec::new();engine.stop(&mut output);
        assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:63}));
    }
    #[test]
    fn fit_save_undo_and_recording_use_existing_route_and_own_path() {
        let mut engine=setup(3,1);let saved=crate::persist::serialize(&engine);
        let mut restored=Engine::new(48000,12000);assert!(crate::persist::load(&mut restored,&saved));
        assert_eq!(restored.source_routes,engine.source_routes);
        let mut output=Vec::new();crate::command::apply_batch(&mut engine,"usnap 2 3",&mut output);
        engine.source_route_set("3 1 1 0 2 0 1");
        crate::command::apply_batch(&mut engine,"uswap 2 3",&mut output);
        assert_eq!(engine.source_routes[3].alignment,Alignment::FitWindow);
        engine.recording=true;engine.rec_track=3;
        assert_eq!(pitches(&tick(&mut engine),3),vec![30]);
        assert_eq!(engine.tracks[1].clips[0].notes.len(),4);
        for legacy in ["3 1 1 0 2 0 0","3 1 1 0 2 0 1"] {
            assert!(engine.source_route_set(legacy));
            assert_ne!(engine.source_routes[3].alignment,Alignment::FitWindow);
        }
    }
    #[test]
    fn fit_relaunch_follows_actor_reset_and_ignores_donor_phase_reset() {
        for relaunched in [1,3] {
            let mut engine=setup(3,1);
            engine.tracks[3].clips[0].set_loop(0,32);
            for _ in 0..384 {tick(&mut engine);}
            engine.tracks[relaunched].queued_slot=Some(0);
            assert_eq!(pitches(&tick(&mut engine),3),if relaunched==3 {vec![60]} else {vec![62]});
        }
    }
    #[test]
    fn fit_edits_and_empty_actor_are_read_without_material_cache() {
        let mut engine=setup(3,1);engine.tracks[3].clips[0].notes.clear();
        engine.tracks[1].clips[0].notes[0].tick=48;
        assert_eq!(pitches(&tick(&mut engine),3),vec![63],"before first onset carries last group, like Timeline");
        engine.tracks[1].clips[0].notes[1].pitch=72;
        for _ in 1..96 {tick(&mut engine);}
        assert_eq!(pitches(&tick(&mut engine),3),vec![72]);
        assert!(engine.source_preview(3).unwrap().contains("\"alignment\":2"));
    }
}

#[cfg(test)]
mod live_midi_head_tests {
    use super::*;
    use crate::source_route::{Alignment,ClipRef};
    fn engine_with_sparse_source() -> Engine {
        let mut engine=Engine::new(48000,12000);
        engine.playing=true;
        for track in [1,2,3] {
            engine.tracks[track].playing_slot=Some(0);
            engine.tracks[track].clips[0].set_loop(0,16);
        }
        let source=&mut engine.tracks[1].clips[0];
        source.add_note_raw(0,0,36,60,100);
        source.add_note_raw(0,0,36,64,100);
        source.add_note_raw(8,192,36,67,100);
        source.add_note_raw(12,288,36,69,100);
        // An eighth-note donor drives a much sparser three-event melody.
        for index in 0..8_u32 {
            engine.tracks[2].clips[0].add_note_raw(
                (index*2) as u16,index*48,24,36,100);
        }
        engine.tracks[3].clips[0].add_note_raw(0,0,24,30,100);
        assert!(engine.source_route_set("3 1 1 0 2 0 3"));
        engine
    }
    fn tick(engine:&mut Engine)->Vec<OutEvent> {
        let mut output=Vec::new();engine.advance_block(250,&mut output);output
    }
    fn ons(output:&[OutEvent])->Vec<u8> {
        output.iter().filter_map(|event|match event {
            OutEvent::NoteOn{track:3,pitch,..}=>Some(*pitch),_=>None
        }).collect()
    }
    #[test]
    fn sparse_source_events_follow_donor_rhythm_as_dual_forward_reverse_heads() {
        let mut engine=engine_with_sparse_source();
        let original=engine.tracks[1].clips[0].notes.clone();
        let mut attacks=Vec::new();
        let mut releases=Vec::new();
        for position in 0..=240 {
            let events=tick(&mut engine);
            if !ons(&events).is_empty(){attacks.push((position,ons(&events)));}
            let count=events.iter().filter(|event|matches!(event,OutEvent::NoteOff{track:3,..})).count();
            if count>0{releases.push((position,count));}
        }
        assert_eq!(attacks,vec![
            (0,vec![60,64,69]),(48,vec![67]),(96,vec![69,60,64]),
            (144,vec![60,64,69]),(192,vec![67]),(240,vec![69,60,64])
        ]);
        assert_eq!(releases,vec![(24,3),(72,1),(120,3),(168,3),(216,1)]);
        // Donor playback legitimately updates transient fired flags. The
        // authored notes, pitches and dynamics must remain unmodified.
        let material=|notes:&[crate::clip::Note]|notes.iter()
            .map(|note|(note.tick,note.pitch,note.vel,note.gate)).collect::<Vec<_>>();
        assert_eq!(material(&engine.tracks[1].clips[0].notes),material(&original));
    }
    #[test]
    fn solo_reverse_pingpong_and_forward_heads_share_one_note_owner() {
        for (mode,expected) in [
            (0,vec![60,64]),
            (1,vec![60,64,69]),
            (2,vec![60,64]),
            (3,vec![60,64]),
        ] {
            let mut engine=engine_with_sparse_source();
            let mut route=engine.source_routes[3];route.head_mode=mode;
            assert!(engine.source_route_set(&route.message(3)));
            assert_eq!(ons(&tick(&mut engine)),expected,"mode {mode}");
        }
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_mode=2;route.head_first_offset=1;route.head_second_offset=2;
        assert!(engine.source_route_set(&route.message(3)));
        assert_eq!(ons(&tick(&mut engine)),vec![67,69]);
        // At the next grain the two heads read different note groups.
        for _ in 1..48{tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![69,67]);
        assert_eq!(engine.gates.iter().filter(|gate|gate.track==3).count(),2);
    }
    #[test]
    fn head_settings_reload_and_bad_values_fail_atomically() {
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_mode=3;route.head_first_offset=7;route.head_second_offset=15;
        assert!(engine.source_route_set(&route.message(3)));
        let text=route.message(3);
        assert_eq!(text.split_whitespace().count(),30);
        assert!(engine.source_preview(3).unwrap().contains("\"alignment\":3"));
        assert!(engine.source_preview(3).unwrap().contains("\"head_first_offset\":7"));
        let saved=crate::persist::serialize(&engine);
        let mut loaded=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut loaded,&saved));
        assert_eq!(loaded.source_routes[3],route);
        let before=engine.source_routes;
        let mut fields=text.split_whitespace().map(str::to_owned).collect::<Vec<_>>();
        fields[27]="4".to_owned();
        assert!(!engine.source_route_set(&fields.join(" ")));
        fields[27]="3".to_owned();fields[28]="16".to_owned();
        assert!(!engine.source_route_set(&fields.join(" ")));
        fields[28]="7".to_owned();fields.pop();
        assert!(!engine.source_route_set(&fields.join(" ")));
        assert_eq!(engine.source_routes,before);
        assert!(engine.source_route_set("3 1 1 0 2 0 0"));
        assert_eq!(engine.source_routes[3].head_mode,1);
        assert_eq!(engine.source_routes[3].alignment,Alignment::Sequential);
    }
    #[test]
    fn mute_source_loss_and_recording_preserve_release_and_gate_ownership() {
        let mut engine=engine_with_sparse_source();
        assert_eq!(ons(&tick(&mut engine)),vec![60,64,69]);
        engine.tracks[1].muted=true;
        for position in 1..=48 {
            let events=tick(&mut engine);
            if position==24 {
                for pitch in [60,64,69] {
                    assert!(events.contains(&OutEvent::NoteOff{track:3,pitch}));
                }
            }
            assert!(ons(&events).is_empty());
        }
        engine.tracks[1].muted=false;
        for _ in 49..96 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![67]);
        let mut stop=Vec::new();engine.stop(&mut stop);
        assert!(stop.contains(&OutEvent::NoteOff{track:3,pitch:67}));
        assert!(engine.gates.iter().all(|gate|gate.track!=3));
        let mut engine=engine_with_sparse_source();
        engine.recording=true;engine.rec_track=3;
        assert_eq!(ons(&tick(&mut engine)),vec![30],"recording uses Own, never flattens live readers");
    }
    #[test]
    fn independent_field_drivers_scrub_sparse_chord_groups_on_donor_attacks_only() {
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_first_driver=3; // shared Field 1, X
        route.head_second_driver=4; // shared Field 2, Y
        assert!(engine.source_route_set(&route.message(3)));
        assert_eq!(route.message(3).split_whitespace().count(),32);
        engine.source_position_inputs.field[0]=Some(0);
        engine.source_position_inputs.field[1]=Some(16383);
        // Head 1 = C/E, reverse head 2 at end = C/E; no double triggers.
        assert_eq!(ons(&tick(&mut engine)),vec![60,64]);
        assert!(engine.source_preview(3).unwrap().contains("\"head_positions\":[0,16383]"));
        // Moving X/Y does not directly synthesize anything until a donor attack.
        engine.source_position_inputs.field[0]=Some(16383);
        engine.source_position_inputs.field[1]=Some(0);
        for position in 1..48 {
            let events=tick(&mut engine);
            assert!(ons(&events).is_empty(),"no idle retrigger at tick {position}");
            if position==24{
                assert!(events.contains(&OutEvent::NoteOff{track:3,pitch:60}));
                assert!(events.contains(&OutEvent::NoteOff{track:3,pitch:64}));
            }
        }
        // Both independently driven heads now choose the last source event.
        assert_eq!(ons(&tick(&mut engine)),vec![69]);
        engine.source_position_inputs.field[0]=Some(8192);
        engine.source_position_inputs.field[1]=Some(8192);
        for _ in 49..96 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![67]);
        let mut output=Vec::new();engine.stop(&mut output);
        assert!(output.contains(&OutEvent::NoteOff{track:3,pitch:67}));
        assert!(engine.gates.is_empty());
    }
    #[test]
    fn local_drivers_and_missing_field_fall_back_to_independent_clocked_heads() {
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_first_driver=1;route.head_second_driver=2;
        route.head_mode=2; // ping-pong progresses 0,1,2,1... without a Field source
        assert!(engine.source_route_set(&route.message(3)));
        engine.source_position_inputs.local[3]=[Some(16383),Some(0)];
        assert_eq!(ons(&tick(&mut engine)),vec![69,60,64]);
        engine.source_position_inputs.local[3]=[None,None];
        for _ in 1..48 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![67],"fallback resumes accepted rhythm sequence");
        for _ in 49..96 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![69],"undriven reader reaches the far endpoint");
        for _ in 97..144 {tick(&mut engine);}
        assert_eq!(ons(&tick(&mut engine)),vec![60,64,67],"pingpong reverses at the boundary");
    }
    #[test]
    fn source_driver_values_round_trip_and_reject_bad_optional_messages() {
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_first_driver=3;
        route.head_second_driver=18;
        assert!(engine.source_route_set(&route.message(3)));
        assert_eq!(route.message(3).split_whitespace().count(),32);
        let saved=crate::persist::serialize(&engine);
        let mut restored=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut restored,&saved));
        assert_eq!(restored.source_routes[3],route);
        let unchanged=engine.source_routes;
        let mut fields=route.message(3).split_whitespace().map(str::to_owned).collect::<Vec<_>>();
        for (index,invalid) in [(30,"21"),(31,"-1")] {
            let original=fields[index].clone();
            fields[index]=invalid.to_owned();
            assert!(!engine.source_route_set(&fields.join(" ")));
            fields[index]=original;
        }
        fields.pop();
        assert!(!engine.source_route_set(&fields.join(" ")));
        assert_eq!(engine.source_routes,unchanged);
        // Legacy Event Heads with 30 fields and earlier 7-field routes preserve
        // their exact serialization and disabled position-driver defaults.
        assert!(engine.source_route_set("3 1 1 0 2 0 3"));
        assert_eq!(engine.source_routes[3].head_first_driver,0);
        assert_eq!(engine.source_routes[3].head_second_driver,0);
        assert_eq!(engine.source_routes[3].message(3).split_whitespace().count(),30);
        assert!(engine.source_route_set("3 1 1 0 2 0 0"));
        assert_eq!(engine.source_routes[3].message(3).split_whitespace().count(),19);
    }
    #[test]
    fn record_head_motion_samples_only_accepted_attacks_and_replays_exact_midi_gates() {
        for radius in [0,2] {
            check_head_motion_replay(radius);
        }
    }
    fn check_head_motion_replay(radius:u8) {
        use crate::shared_context::Value;
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_capture=true;
        route.head_spray=radius;route.head_seed=if radius==0 {0} else {41};
        route.head_first_driver=3;route.head_second_driver=4;
        assert!(engine.source_route_set(&route.message(3)));
        assert_eq!(route.message(3).split_whitespace().count(),if radius==0 {33} else {35});
        engine.recording=true;engine.rec_track=3;
        let mut original=Vec::new();
        for position in 0..384 {
            let first=match position / 48 % 3 {0=>0,1=>16383,_=>8192};
            let second=match position / 48 % 3 {0=>16383,1=>0,_=>8192};
            engine.source_position_inputs.field[0]=Some(first);
            engine.source_position_inputs.field[1]=Some(second);
            let output=tick(&mut engine);
            for event in output {
                if matches!(event,OutEvent::NoteOn{track:3,..}|OutEvent::NoteOff{track:3,..}) {
                    original.push((position,event));
                }
            }
        }
        assert!(!original.is_empty());
        assert!(!original.iter().any(|(_,event)|matches!(event,
            OutEvent::NoteOn{pitch:30,..})),"opted-in Record never doubles Own playback");
        let events=engine.tracks[3].clips[0].shared_events.iter().filter(|event|event.kind==3).copied().collect::<Vec<_>>();
        assert_eq!(events.len(),8,"only the eight accepted 1/8-note attacks were captured");
        assert_eq!(events[0].tick,0);
        assert_eq!(events[0].value,Value{on:true,a:0,b:16383,c:0});
        assert_eq!(events[1].tick,48);
        assert_eq!(events[1].value,Value{on:true,a:16383,b:0,c:0});
        assert!(events.iter().all(|event|event.tick%48==0));
        let saved=crate::persist::serialize(&engine);
        let mut replay=Engine::new(48000,12000);
        assert!(crate::persist::load(&mut replay,&saved));
        assert_eq!(replay.tracks[3].clips[0].shared_events,engine.tracks[3].clips[0].shared_events);
        assert_eq!(replay.source_routes[3],route);
        replay.recording=false;replay.playing=true;
        for track in [1,2,3]{
            replay.tracks[track].playing_slot=Some(0);
            replay.tracks[track].pos_tick=0;
            replay.tracks[track].cycle=0;
            replay.tracks[track].clips[0].release_pass_flags();
        }
        route.head_capture=false;
        route.head_first_driver=19;route.head_second_driver=20;
        assert!(replay.source_route_set(&route.message(3)));
        assert_eq!(route.message(3).split_whitespace().count(),if radius==0 {32} else {35});
        let mut playback=Vec::new();
        for position in 0..384 {
            // Observed live channels can disappear: recorded clip events
            // must still replay deterministically at accepted donor attacks.
            replay.source_position_inputs.field[0]=None;
            replay.source_position_inputs.field[1]=None;
            for event in tick(&mut replay) {
                if matches!(event,OutEvent::NoteOn{track:3,..}|OutEvent::NoteOff{track:3,..}) {
                    playback.push((position,event));
                }
            }
        }
        assert_eq!(playback,original,"onsets and all note-off gates match the recorded live heads");
    }
    #[test]
    fn capture_is_opt_in_independent_and_bounded_and_never_advances_at_idle() {
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_capture=true;route.head_first_driver=3;route.head_second_driver=4;
        assert!(engine.source_route_set(&route.message(3)));
        engine.recording=true;engine.rec_track=3;
        engine.source_position_inputs.field[0]=Some(4096);
        engine.source_position_inputs.field[1]=Some(16383);
        assert_eq!(ons(&tick(&mut engine)),vec![67,60,64]);
        assert_eq!(engine.tracks[3].clips[0].shared_events.len(),1);
        for _ in 1..48 {tick(&mut engine);}
        assert_eq!(engine.tracks[3].clips[0].shared_events.len(),1,
            "gesture movement and UI repaint do not record an idle event");
        // Muted donor cannot create motion samples.
        engine.tracks[2].muted=true;
        for _ in 0..100 {tick(&mut engine);}
        assert_eq!(engine.tracks[3].clips[0].shared_events.len(),1);
        engine.tracks[2].muted=false;
        assert_eq!(engine.tracks[1].clips[0].shared_events.len(),0,"pitch source untouched");
        assert_eq!(engine.tracks[2].clips[0].shared_events.len(),0,"rhythm source untouched");
        // Capture refuses self-sourcing (and unarmed legacy routes keep Own).
        route.rhythm=Some(ClipRef{track:3,slot:0});
        assert!(engine.source_route_set(&route.message(3)));
        assert!(!engine.head_motion_capture_active(3));
        let before=engine.tracks[3].clips[0].shared_events.len();
        tick(&mut engine);
        assert_eq!(engine.tracks[3].clips[0].shared_events.len(),before);
        // A recorded head driver must not write back onto itself.
        route.rhythm=Some(ClipRef{track:2,slot:0});
        route.head_first_driver=19;
        assert!(engine.source_route_set(&route.message(3)));
        assert!(!engine.head_motion_capture_active(3));
    }
    #[test]
    fn capture_route_undo_and_legacy_source_formats_are_unchanged() {
        let mut engine=engine_with_sparse_source();let mut output=Vec::new();
        let legacy=engine.source_routes[3].message(3);
        assert_eq!(legacy.split_whitespace().count(),30);
        let before=engine.undo_snapshot();
        crate::command::apply_batch(&mut engine,"usnap 131 3",&mut output);
        let mut route=engine.source_routes[3];
        route.head_capture=true;route.head_first_driver=3;route.head_second_driver=4;
        assert!(engine.source_route_set(&route.message(3)));
        let full=route.message(3);assert_eq!(full.split_whitespace().count(),33);
        let mut parts=full.split_whitespace().map(str::to_owned).collect::<Vec<_>>();
        parts[32]="2".into();assert!(!engine.source_route_set(&parts.join(" ")));
        parts[32]="1".into();parts[30]="21".into();
        assert!(!engine.source_route_set(&parts.join(" ")));
        parts[30]="3".into();parts.pop();
        assert!(engine.source_route_set(&parts.join(" ")));
        assert!(!engine.source_routes[3].head_capture);
        assert_eq!(engine.source_routes[3].message(3).split_whitespace().count(),32);
        assert!(engine.source_route_set(&full));
        crate::command::apply_batch(&mut engine,"ucommit 131",&mut output);
        crate::command::apply_batch(&mut engine,"uswap 131 132",&mut output);
        assert_eq!(engine.undo_snapshot(),before);
        assert!(engine.source_route_set(&legacy));
        assert!(!engine.source_routes[3].head_capture);
    }
    #[test]
    fn spray_wire_rejects_partial_and_out_of_range_updates_atomically() {
        let mut engine=engine_with_sparse_source();
        let mut route=engine.source_routes[3];
        route.head_seed=127;
        assert!(route.head_spray_at(3,0,123).is_none(),"zero radius bypasses the draw");
        route.head_spray=8;
        let wire=route.message(3);
        assert!(engine.source_route_set(&wire));
        assert_eq!(engine.source_routes[3],route);
        let prefix=wire.rsplitn(3,' ').last().unwrap();
        for invalid in ["1","-1 0","9 0","2 -1","2 128","2 3 4"] {
            assert!(!engine.source_route_set(&format!("{prefix} {invalid}")));
            assert_eq!(engine.source_routes[3],route);
        }
    }
    #[test]
    fn source_reorder_and_follower_pitch_mapping_keep_rhythm_independence() {
        let mut engine=engine_with_sparse_source();
        let source=engine.tracks[1].clips[0].notes.clone();
        engine.tracks[1].clips[0].notes.reverse();
        for note in &mut engine.tracks[1].clips[0].notes {
            note.input_key=crate::follower_input::InputKey::new(0,1);
        }
        engine.follower_inputs[3]=crate::follower_input::InputKey::new(2,1);
        let mut pitches=ons(&tick(&mut engine));pitches.sort_unstable();
        assert_eq!(pitches,vec![62,66,71],"chord voices need not keep storage order");
        assert_eq!(engine.tracks[1].clips[0].notes.len(),source.len());
        let mut route=engine.source_routes[3];
        route.rhythm=Some(ClipRef{track:2,slot:0});
        assert_eq!(route.alignment,Alignment::EventHeads);
    }
}
