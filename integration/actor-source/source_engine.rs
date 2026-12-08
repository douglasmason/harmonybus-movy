impl Engine {
    /// Explicitly opt-in to recording the accepted head-position observations
    /// into the current actor clip. Ordinary Record continues to play Own unless
    /// these safe source-preconditions are all true. No separate transport or
    /// runtime gesture recorder exists.
    fn head_motion_capture_active(&self,actor:usize)->bool {
        if !self.recording || !self.playing || !self.records_track(actor) {return false;}
        let Some(slot)=self.tracks[actor].playing_slot else {return false;};
        let route=self.source_routes[actor];
        route.enabled && route.alignment==crate::source_route::Alignment::EventHeads
            && route.head_capture
            && route.head_first_driver<=18 && route.head_second_driver<=18
            && route.pitch.is_some_and(|donor|donor.track!=actor)
            && route.rhythm.is_some_and(|donor|donor.track!=actor)
            && self.tracks[actor].active_clip==slot
            && self.tracks[actor].clips[slot].exists()
    }

    /// Bounded, read-only snapshot of one actor. Gate pitches are sequencer
    /// inputs to HB, not a prediction of final harmony/arp rendering.
    pub fn source_preview(&self, actor: usize) -> Option<String> {
        use std::fmt::Write;
        let track=self.tracks.get(actor)?;
        let route=self.source_routes[actor];
        let recording=self.recording && self.records_track(actor);
        let mut text=format!("{{\"schema\":1,\"actor\":{},\"enabled\":{},\"playing\":{},\"muted\":{},\"recording\":{},\"instrument_fit\":{},\"expression_fit\":{},\"alignment\":{},\"timeline\":{},\"sources\":[",actor,route.enabled,self.playing,track.muted,recording,route.instrument_fit,route.expression_fit,route.alignment as u8,(route.alignment==crate::source_route::Alignment::Timeline));
        for (dimension,configured) in [route.pitch,route.rhythm,route.expression,route.instrument,route.hb_render,route.note_ops,route.grid_holds,route.gestures].into_iter().enumerate() {
            if dimension>0 {text.push(',');}
            let resolved=configured.or_else(||track.playing_slot.map(|slot|crate::source_route::ClipRef{track:actor,slot}));
            if let Some(reference)=resolved {
                let donor=&self.tracks[reference.track];let clip=&donor.clips[reference.slot];
                let active=self.playing && !donor.muted && donor.playing_slot==Some(reference.slot) && clip.exists();
                let phase=donor.pos_tick.saturating_sub(clip.loop_start_ticks());
                let selected=if (dimension==0 && route.alignment==crate::source_route::Alignment::FitWindow)
                    || (dimension==2 && route.expression_fit) || (dimension==3 && route.instrument_fit) {
                    track.playing().map_or(phase,|actor_clip|crate::source_route::fitted_phase(
                        track.pos_tick,actor_clip.loop_start_ticks(),actor_clip.length_ticks(),0,clip.length_ticks()))
                } else {phase};
                write!(&mut text,"{{\"track\":{},\"slot\":{},\"active\":{},\"phase_ticks\":{},\"selection_phase_ticks\":{},\"length_ticks\":{}}}",reference.track,reference.slot,active,phase,selected,clip.length_ticks()).unwrap();
            } else {text.push_str("null");}
        }
        write!(&mut text,"],\"rhythm_pitch\":{},\"rhythm_amount\":{},\"rhythm_answer\":{},\"generator_owned\":{},\"generator_rhythm\":{},\"duck_depth\":{},\"duck_release\":{},\"head_spray\":{},\"head_seed\":{},\"head_mode\":{},\"head_first_offset\":{},\"head_second_offset\":{},\"head_capture\":{},\"head_events\":{},\"head_drivers\":[{},{}],\"head_positions\":[{},{}],\"notes\":[",route.rhythm_pitch.map_or(-1,i32::from),route.rhythm_amount,route.rhythm_answer,self.generator_owns(actor),self.generator_rhythm_following(actor),route.duck_depth,route.duck_release,route.head_spray,route.head_seed,route.head_mode,route.head_first_offset,route.head_second_offset,route.head_capture,
            track.playing().map_or(0,|clip|clip.shared_events.iter().filter(|event|event.kind==3).count()),
            route.head_first_driver,route.head_second_driver,
            self.source_position_inputs.position(actor,route.head_first_driver).map_or(-1,i32::from),
            self.source_position_inputs.position(actor,route.head_second_driver).map_or(-1,i32::from)).unwrap();
        let mut count=0;
        let mut pitches=[false;128];let mut gates=0;
        for gate in &self.gates {if gate.track as usize==actor {pitches[gate.pitch as usize]=true;gates+=1;}}
        // Scan the existing gate owner; never retain another output history.
        for pitch in 0..128u8 {
            if pitches[pitch as usize] {
                if count>0 {text.push(',');}
                write!(&mut text,"{}",pitch).unwrap();count+=1;
            }
        }
        write!(&mut text,"],\"gates\":{}",gates).unwrap();
        if route.observes_rhythm(actor) {
            let feedback=self.rhythm_feedback[actor];
            let step=if self.playing && self.master_tick>0 && self.count_in_left==0 {
                self.rhythm_feedback_step() as i32
            } else {-1};
            write!(&mut text,",\"rhythm_feedback\":{{\"step\":{},\"hits\":{},\"notes\":{},\"softened\":{}}}",
                step,feedback.hits,feedback.notes,feedback.softened).unwrap();
        }
        text.push('}');
        Some(text)
    }

    /// On-demand diagnostics only; never formatted by the audio render loop.
    pub fn source_diagnostics(&self) -> String {
        use std::fmt::Write;
        let mut text=String::from("{\"material\":\"direct\",\"cache_entries\":0,\"actors\":[");
        for actor in 0..NUM_TRACKS {
            if actor>0 {text.push(',');}
            let route=self.source_routes[actor];
            write!(&mut text,"{{\"actor\":{},\"enabled\":{},\"instrument_fit\":{},\"expression_fit\":{},\"alignment\":{},\"timeline\":{},\"gates\":{},\"sources\":[",actor,route.enabled,route.instrument_fit,route.expression_fit,route.alignment as u8,(route.alignment==crate::source_route::Alignment::Timeline),self.gates.iter().filter(|gate|gate.track as usize==actor).count()).unwrap();
            for (dimension,configured) in [route.pitch,route.rhythm,route.expression,route.instrument,route.hb_render,route.note_ops,route.grid_holds,route.gestures].into_iter().enumerate() {
                if dimension>0 {text.push(',');}
                let resolved=configured.or_else(||self.tracks[actor].playing_slot.map(|slot|crate::source_route::ClipRef{track:actor,slot}));
                if let Some(reference)=resolved {
                    let track=&self.tracks[reference.track];let clip=&track.clips[reference.slot];
                    let active=self.playing && !track.muted && track.playing_slot==Some(reference.slot) && clip.exists();
                    write!(&mut text,"{{\"track\":{},\"slot\":{},\"active\":{},\"phase_ticks\":{},\"length_ticks\":{},\"speed_num\":{},\"speed_den\":{}}}",reference.track,reference.slot,active,track.pos_tick.saturating_sub(clip.loop_start_ticks()),clip.length_ticks(),clip.scale_num,clip.scale_den).unwrap();
                } else {text.push_str("null");}
            }
            write!(&mut text,"],\"rhythm_pitch\":{},\"rhythm_amount\":{},\"rhythm_answer\":{},\"generator_owned\":{},\"generator_rhythm\":{},\"duck_depth\":{},\"duck_release\":{},\"head_spray\":{},\"head_seed\":{},\"head_mode\":{},\"head_first_offset\":{},\"head_second_offset\":{},\"head_drivers\":[{},{}]}}",route.rhythm_pitch.map_or(-1,i32::from),route.rhythm_amount,route.rhythm_answer,self.generator_owns(actor),self.generator_rhythm_following(actor),route.duck_depth,route.duck_release,route.head_spray,route.head_seed,route.head_mode,route.head_first_offset,route.head_second_offset,route.head_first_driver,route.head_second_driver).unwrap();
        }
        text.push_str("]}");text
    }

    pub(crate) fn reset_source_duck(&mut self) {
        self.source_duck_targets=0;
        self.source_duck_remaining.fill(0);
        self.rhythm_feedback_targets=0;
        self.rhythm_feedback.fill(Default::default());
    }

    pub fn source_route_set(&mut self, message: &str) -> bool {
        let Some((actor, route))=crate::source_route::Route::parse(message) else {return false;};
        if self.source_routes[actor] != route {
            let previous=self.source_routes[actor];
            if previous.pitch!=route.pitch || previous.rhythm!=route.rhythm || previous.alignment!=route.alignment || previous.enabled!=route.enabled {
                self.source_cursors[actor]=Default::default();
            }
            self.source_automation_seen[actor]=None;
            self.source_automation_cache[actor].fill(None);
            let mask=1u16<<actor;
            self.rhythm_feedback[actor]=Default::default();
            if route.observes_rhythm(actor) {self.rhythm_feedback_targets|=mask;}
            else {self.rhythm_feedback_targets&=!mask;}
            if previous.duck_source(actor)!=route.duck_source(actor) || previous.rhythm_pitch!=route.rhythm_pitch
                || previous.duck_release!=route.duck_release {
                self.source_duck_remaining[actor]=0;
            }
            if route.duck_source(actor).is_some() {self.source_duck_targets|=mask;}
            else {self.source_duck_targets&=!mask;}
            self.source_routes[actor]=route;
            self.dirty=true;
        }
        true
    }

    /// Sample the last raw note at the donor's independently captured phase.
    /// Tied chord entries use the last stored note, matching legacy Own behavior.
    fn source_phase_note(&self, reference: crate::source_route::ClipRef) -> Option<crate::clip::Note> {
        self.source_note_at(reference,self.source_positions[reference.track])
    }

    pub(crate) fn source_note_at(&self, reference: crate::source_route::ClipRef, phase:u32) -> Option<crate::clip::Note> {
        let clip=&self.tracks[reference.track].clips[reference.slot];
        let notes=||clip.notes.iter().take(crate::clip::MAX_NOTES).filter(|note|
            note.vel>0 && !note.suppress && note.tick>=clip.loop_start_ticks() && note.tick<clip.loop_end_ticks());
        notes().filter(|note|note.tick<=phase).max_by_key(|note|note.tick)
            .or_else(||notes().max_by_key(|note|note.tick)).cloned()
    }

    /// service_tick increments the transport tick before running the sequencers.
    fn rhythm_feedback_step(&self)->u32 {
        (self.master_tick.saturating_sub(1) % u64::from(crate::TICKS_PER_BAR)) as u32 / TICKS_PER_STEP
    }

    /// Finish the current master tick after every donor has reported its accepted hits.
    fn finish_source_rhythm(&mut self,events:&mut [OutEvent]) {
        let mut gains=[10_000u16;NUM_TRACKS];
        let mut targets=self.source_duck_targets;
        let cell=1u16<<self.rhythm_feedback_step();
        while targets!=0 {
            let actor=targets.trailing_zeros() as usize;
            targets&=targets-1;
            let remaining=self.source_duck_remaining[actor];
            if remaining==0 {continue;}
            let route=self.source_routes[actor];
            let available=route.rhythm.is_some_and(|source|
                self.source_playing_slots[source.track]==Some(source.slot) && self.tracks[source.track].clips[source.slot].exists())
                && self.source_playing_slots[actor].is_some() && !self.generator_free(actor)
                && !(self.recording && self.records_track(actor));
            if !available {self.source_duck_remaining[actor]=0;continue;}
            if remaining==route.duck_ticks() {self.rhythm_feedback[actor].hits|=cell;}
            let attenuation=u32::from(route.duck_depth)*100*u32::from(remaining)/u32::from(route.duck_ticks());
            gains[actor]=10_000-attenuation as u16;
            self.source_duck_remaining[actor]=remaining-1;
        }
        for event in events {
            if let OutEvent::NoteOn{track,vel,..}=event {
                let actor=usize::from(*track);
                if *vel==0 || self.rhythm_feedback_targets & (1u16<<actor)==0 {continue;}
                self.rhythm_feedback[actor].notes|=cell;
                let gain=gains[actor];
                if gain<10_000 {
                    let original=*vel;
                    *vel=((u32::from(original)*u32::from(gain)+5000)/10_000).max(1) as u8;
                    if *vel<original {self.rhythm_feedback[actor].softened|=cell;}
                }
            }
        }
    }

    /// Raw source views are resolved only at accepted rhythm attacks. No cached
    /// pointers survive an edit, launch, load, or eviction. At most MAX_NOTES
    /// entries are examined per source attack, never on an idle audio block.
    fn source_attack(&mut self, rhythm_track: usize, rhythm_slot: usize, rhythm: &crate::source_route::RhythmAttack, out: &mut Vec<OutEvent>) {
        use crate::source_route::ClipRef;
        // Raw donor decisions are available here even when the destination uses its own clock.
        let mut targets=self.source_duck_targets;
        while targets!=0 {
            let actor=targets.trailing_zeros() as usize;
            targets&=targets-1;
            let route=self.source_routes[actor];
            if route.rhythm==Some(ClipRef{track:rhythm_track,slot:rhythm_slot})
                && rhythm.duration(route.rhythm_pitch).is_some() {
                self.source_duck_remaining[actor]=route.duck_ticks();
            }
        }
        for actor in 0..NUM_TRACKS {
            let route=self.source_routes[actor];
            let capture=self.head_motion_capture_active(actor);
            if !route.enabled || self.tracks[actor].muted ||
                (self.recording && self.records_track(actor) && !capture) {continue;}
            let Some(actor_slot)=self.tracks[actor].playing_slot else {continue;};
            if !self.tracks[actor].clips[actor_slot].exists() {continue;}
            let own=ClipRef{track:actor,slot:actor_slot};
            let incoming=ClipRef{track:rhythm_track,slot:rhythm_slot};
            let configured=route.rhythm.unwrap_or(own);
            if incoming!=configured && incoming!=own {continue;}
            let phase=self.source_positions[actor].saturating_sub(self.tracks[actor].clips[actor_slot].loop_start_ticks());
            let following=configured==own || route.follows_rhythm(actor,actor_slot,phase);
            if incoming!=if following {configured}else{own} {continue;}
            // Rejected lanes are rests: do not consume the pitch sequence or
            // apply another actor's controls until a matching onset arrives.
            // The lane filter belongs to the selected donor, not the actor's
            // complementary own rhythm. Own-source routes retain legacy filtering.
            let Some(duration)=rhythm.duration(if following {route.rhythm_pitch}else{None}) else {continue;};
            if incoming!=own {
                self.rhythm_feedback[actor].hits|=1u16<<self.rhythm_feedback_step();
            }
            // A donor can run before its destination in the track loop. Resolve
            // destination controls first, without advancing its clock or replaying
            // an actor that already ran (and may now point at the next tick).
            if self.shared_tick_seen[actor]!=self.master_tick {
                self.grid_tick(actor,out);
                self.shared_track(actor,out);
                self.emit_automation(actor,actor_slot,(self.source_positions[actor]/TICKS_PER_STEP) as u16,out);
            }
            let source=route.pitch.unwrap_or(own);
            let source_track=&self.tracks[source.track];
            if source_track.playing_slot!=Some(source.slot) || source_track.muted {continue;}
            let clip=&source_track.clips[source.slot];
            if !clip.exists() {continue;}
            // An explicitly selected expression clip must be available before
            // consuming a sequential pitch. Read raw notes, never its own route.
            let expression_source=route.expression.unwrap_or(own);
            let expression_track=&self.tracks[expression_source.track];
            let expression_clip=&expression_track.clips[expression_source.slot];
            if expression_track.muted || expression_track.playing_slot!=Some(expression_source.slot) || !expression_clip.exists() {continue;}
            let pitch_phase=if route.alignment==crate::source_route::Alignment::FitWindow {
                let actor_clip=&self.tracks[actor].clips[actor_slot];
                crate::source_route::fitted_phase(self.source_positions[actor],actor_clip.loop_start_ticks(),
                    actor_clip.length_ticks(),clip.loop_start_ticks(),clip.length_ticks())
            } else {self.source_positions[source.track]};
            // Stored samples are ordinary clip-owned 14-bit shared events.
            // Live Field readings and the recorded heads share the same
            // event-group selector, gate owner and rhythm clock.
            let captured_phase=self.source_positions[actor];
            let recorded=if route.head_first_driver>=19||route.head_second_driver>=19 {
                let own_clip=&self.tracks[actor].clips[actor_slot];
                crate::shared_context::at(&own_clip.shared_events,3,captured_phase,
                    own_clip.loop_start_ticks(),own_clip.length_ticks()).map(|(event,_)|event.value)
            }else{None};
            let head_positions=[route.head_first_driver,route.head_second_driver].map(|driver|
                match driver {
                    19=>recorded.and_then(|event|(event.a>=0).then_some(event.a as u16)),
                    20=>recorded.and_then(|event|(event.b>=0).then_some(event.b as u16)),
                    _=>self.source_position_inputs.position(actor,driver),
                });
            let cursor=&mut self.source_cursors[actor];
            if cursor.source!=Some(source) {*cursor=crate::source_route::Cursor{source:Some(source),..Default::default()};}
            let start=clip.loop_start_ticks();let end=clip.loop_end_ticks();
            let eligible=|note: &&crate::clip::Note| note.vel>0 && !note.suppress && note.tick>=start && note.tick<end;
            let onset=if route.alignment==crate::source_route::Alignment::EventHeads {
                crate::midi_grain::live_next_onset(clip,cursor.onset)
            } else if route.alignment!=crate::source_route::Alignment::Sequential {
                // Captured before any track advances on this master tick, so
                // source track numbering cannot change the selected pitch.
                let phase=pitch_phase;
                clip.notes.iter().take(crate::clip::MAX_NOTES).filter(eligible).filter(|note|note.tick<=phase).map(|note|note.tick).max()
                    .or_else(||clip.notes.iter().take(crate::clip::MAX_NOTES).filter(eligible).map(|note|note.tick).max())
            } else {
                clip.notes.iter().take(crate::clip::MAX_NOTES).filter(eligible).filter(|note|cursor.onset.map_or(true,|last|note.tick>last)).map(|note|note.tick).min()
                    .or_else(||clip.notes.iter().take(crate::clip::MAX_NOTES).filter(eligible).map(|note|note.tick).min())
            };
            let Some(onset)=onset else {continue;};
            let (first_head,second_head)=if route.alignment==crate::source_route::Alignment::EventHeads {
                let Some(pair)=crate::midi_grain::live_head_onsets_driven(clip,onset,
                    route.head_mode as usize,route.head_first_offset as usize,
                    route.head_second_offset as usize,Some(cursor.accepted as usize),
                    head_positions,route.head_spray_at(actor,actor_slot,captured_phase)) else {continue;};
                pair
            } else {(onset,None)};
            cursor.onset=Some(onset);
            if route.alignment==crate::source_route::Alignment::EventHeads {
                // Advances only on a valid accepted donor hit, never on
                // UI reads or missing-source beats; the rhythm clock owns time.
                cursor.accepted=cursor.accepted.wrapping_add(1);
            }
            let length=clip.notes.len().min(crate::clip::MAX_NOTES);
            let destination=if source!=own {self.source_phase_note(own)} else {None};
            let expression=route.expression.map(|reference| {
                let phase=if route.expression_fit {
                    let actor_clip=&self.tracks[actor].clips[actor_slot];
                    crate::source_route::fitted_phase(self.source_positions[actor],actor_clip.loop_start_ticks(),
                        actor_clip.length_ticks(),expression_clip.loop_start_ticks(),expression_clip.length_ticks())
                } else {self.source_positions[reference.track]};
                self.source_note_at(reference,phase)
            });
            // Operations are immutable note-relative outcomes, not timed holds.
            // An unavailable donor restores the existing destination behavior.
            let note_ops=route.note_ops.filter(|reference| {
                let track=&self.tracks[reference.track];
                !track.muted && track.playing_slot==Some(reference.slot) && track.clips[reference.slot].exists()
            }).map(|reference|self.source_phase_note(reference).and_then(|note|note.actions));
            let mut emitted_pitches=[false;128];
            for selected_onset in [Some(first_head),second_head].into_iter().flatten() {
                for index in 0..length {
                    let note=&self.tracks[source.track].clips[source.slot].notes[index];
                    if note.tick!=selected_onset || note.vel==0 || note.suppress {continue;}
                    // A same-pitch collision from two heads has one gate owner.
                    // Keep old Sequential/Timeline/Fill behavior unchanged.
                    if route.alignment==crate::source_route::Alignment::EventHeads {
                        if note.rendered || emitted_pitches[note.pitch as usize] {continue;}
                        emitted_pitches[note.pitch as usize]=true;
                    }
                    let mut note=note.clone();
                if source != own {
                    // Only pitches are borrowed. Expression and per-note
                    // operations default to the destination actor's material.
                    note.vel=destination.as_ref().map_or(100,|entry|entry.vel);
                    note.pressure=destination.as_ref().map_or_else(Vec::new,|entry|entry.pressure.clone());
                    note.actions=destination.as_ref().and_then(|entry|entry.actions);
                }
                if let Some(expression)=&expression {
                    note.vel=expression.as_ref().map_or(100,|entry|entry.vel);
                    note.pressure=expression.as_ref().map_or_else(Vec::new,|entry|entry.pressure.clone());
                }
                if let Some(actions)=note_ops {note.actions=actions;}
                // Preserve source key/rendered metadata, but resolve the output
                // on the destination actor through the ordinary HB MIDI path.
                self.emit_clip_note(actor,source.track,source.slot,note,Some(duration),None,
                    Default::default(),true,rhythm_track,out);
                }
            }
            if capture {
                // A Head Motion take records the *sample used for this attack*,
                // not every input frame. Every note/chord group still emits
                // through the original sequencer and remains editable.
                let value=crate::shared_context::Value{on:true,
                    a:head_positions[0].map_or(-1,i32::from),
                    b:head_positions[1].map_or(-1,i32::from),c:0};
                let target=&mut self.tracks[actor].clips[actor_slot];
                let same_tick=target.shared_events.binary_search_by_key(&(3,captured_phase),
                    |event|(event.kind,event.tick)).is_ok();
                if same_tick||target.shared_events.len()<crate::shared_context::LIMIT {
                    crate::shared_context::record(&mut target.shared_events,
                        crate::shared_context::Event{tick:captured_phase,kind:3,value});
                    self.dirty=true;
                }
            }
        }
    }
}
