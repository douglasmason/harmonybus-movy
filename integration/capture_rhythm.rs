impl Engine {
    /// Read completed taps on demand. Transport edges already separate the ring's two clocks.
    fn visit_capture_notes<'a>(
        &'a self,
        track: usize,
        mut visit: impl FnMut(usize, &'a CapEvent, u32, u32),
    ) -> Result<u32, &'static str> {
        if track >= NUM_TRACKS {
            return Err("Invalid rhythm track");
        }
        let mut events = self.capture.iter()
            .filter(|event| usize::from(event.track) == track)
            .skip_while(|event| !event.on)
            .peekable();
        let first = events.peek().ok_or("No recent taps on this track")?;
        let (first_tick, first_frame) = (first.abs_tick, first.frame);
        // The ring stores low 32 bits. Recover the transport bar from its 64-bit clock.
        let elapsed = (self.master_tick as u32).wrapping_sub(first_tick);
        let first_phase = if self.playing {
            (self.master_tick.saturating_sub(u64::from(elapsed)) % u64::from(TICKS_PER_BAR)) as u32
        } else {
            0
        };
        let frame_denominator = u128::from(self.clock.sample_rate().max(1)) * 6000;
        let mut held = [None; 128];
        let mut end = 0;
        for (order, event) in events.enumerate() {
            let offset = if self.playing {
                first_phase.checked_add(event.abs_tick.wrapping_sub(first_tick))
            } else {
                let frames = u128::from(event.frame.saturating_sub(first_frame));
                let scaled = frames * u128::from(self.clock.bpm_x100()) * u128::from(PPQN);
                u32::try_from((scaled + frame_denominator / 2) / frame_denominator).ok()
            }.ok_or("Recent rhythm too long")?;
            let voice = held.get_mut(usize::from(event.pitch)).ok_or("Invalid input note")?;
            if event.on {
                if voice.replace((order, event, offset)).is_some() {
                    return Err("Overlapping repeat");
                }
            } else if let Some((order, attack, onset)) = voice.take() {
                let gate = offset.saturating_sub(onset).max(1);
                end = end.max(onset.checked_add(gate).ok_or("Recent rhythm too long")?);
                visit(order, attack, onset, gate);
            }
        }
        if held.iter().any(Option::is_some) {
            return Err("Release taps first");
        }
        if end == 0 {
            return Err("No recent taps on this track");
        }
        if end > u32::from(MAX_STEPS) * TICKS_PER_STEP {
            return Err("Recent rhythm too long");
        }
        Ok(end.div_ceil(TICKS_PER_BAR) * TICKS_PER_BAR)
    }

    pub(crate) fn capture_rhythm(
        &self, track: usize,
    ) -> Result<(u32, crate::clip_fill::RhythmAttacks), &'static str> {
        let mut attacks = crate::clip_fill::RhythmAttacks::new();
        let length = self.visit_capture_notes(track, |_, event, onset, gate| {
            crate::clip_fill::merge_attack(&mut attacks, onset, gate, event.vel);
        })?;
        Ok((length, attacks))
    }

    pub(crate) fn capture_pitch_clip(&self, track: usize) -> Result<Clip, &'static str> {
        if self.track_is_drum(track) {
            return Err("Choose a melodic pitch track");
        }
        let mut completed = Vec::new();
        let length = self.visit_capture_notes(track, |order, event, onset, gate| {
            completed.push((order, event, onset, gate));
        })?;
        if completed.len() > crate::clip::MAX_NOTES {
            return Err("Clip note capacity exceeded");
        }
        // Preserve the attack order within chords even when fingers release in reverse.
        completed.sort_unstable_by_key(|&(order, _, _, _)| order);
        let mut clip = Clip::new();
        clip.length_steps = (length / TICKS_PER_STEP) as u16;
        for (_, event, onset, gate) in completed {
            if event.rendered {
                return Err("Use Capture for rendered notes");
            }
            if event.input_key.is_none()
                && !event.actions.as_ref().is_some_and(crate::recorded_actions::chord_selection) {
                return Err("Recent pitch needs saved input key");
            }
            let step = (onset / TICKS_PER_STEP) as u16;
            clip.add_note_raw(step, onset, gate, event.pitch, event.vel);
            let note = clip.notes.last_mut().ok_or("Empty pitch source")?;
            note.actions = event.actions;
            // Capture holds the concert input pitch. This transient clip has zero
            // transpose, so its per-note scale coordinates must use that basis too.
            note.input_key = event.input_key.map(|mut key| { key.transpose = 0; key });
        }
        Ok(clip)
    }
}
