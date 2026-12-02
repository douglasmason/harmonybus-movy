impl Engine {
    /// Read completed taps on demand. Transport edges already separate the ring's two clocks.
    pub(crate) fn capture_rhythm(
        &self,
        track: usize,
    ) -> Result<(u32, crate::clip_fill::RhythmAttacks), &'static str> {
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
        let mut attacks = crate::clip_fill::RhythmAttacks::new();
        let mut end = 0;
        for event in events {
            let offset = if self.playing {
                first_phase.checked_add(event.abs_tick.wrapping_sub(first_tick))
            } else {
                let frames = u128::from(event.frame.saturating_sub(first_frame));
                let scaled = frames * u128::from(self.clock.bpm_x100()) * u128::from(PPQN);
                u32::try_from((scaled + frame_denominator / 2) / frame_denominator).ok()
            }.ok_or("Recent rhythm too long")?;
            let voice = held.get_mut(usize::from(event.pitch)).ok_or("Invalid input note")?;
            if event.on {
                if voice.replace((offset, event.vel)).is_some() {
                    return Err("Overlapping repeat");
                }
            } else if let Some((onset, velocity)) = voice.take() {
                let gate = offset.saturating_sub(onset).max(1);
                end = end.max(onset.checked_add(gate).ok_or("Recent rhythm too long")?);
                crate::clip_fill::merge_attack(&mut attacks, onset, gate, velocity);
            }
        }
        if held.iter().any(Option::is_some) {
            return Err("Release taps first");
        }
        if attacks.is_empty() {
            return Err("No recent taps on this track");
        }
        if end > u32::from(MAX_STEPS) * TICKS_PER_STEP {
            return Err("Recent rhythm too long");
        }
        Ok((end.div_ceil(TICKS_PER_BAR) * TICKS_PER_BAR, attacks))
    }
}
