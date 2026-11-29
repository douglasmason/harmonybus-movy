// A read-only projection of retrospective input into HB's polyphonic motif steps.
struct CaptureMotifGroup {
    onset: u32,
    release: u32,
    voices: Vec<(u8, u8)>,
}

impl Engine {
    pub fn capture_motif(&self, track: usize) -> Result<String, &'static str> {
        use std::fmt::Write;
        if track >= NUM_TRACKS || self.track_is_drum(track) {
            return Err("Choose a melodic track");
        }
        let mut groups: Vec<CaptureMotifGroup> = Vec::new();
        let mut held: [Option<usize>; 128] = [None; 128];
        let mut origin = None;
        let frame_denominator = u64::from(self.clock.sample_rate()) * 60 * 100;
        for event in self.capture.iter().filter(|event| usize::from(event.track) == track) {
            if origin.is_none() && !event.on { continue; }
            let (first_tick, first_frame) = *origin.get_or_insert((event.abs_tick, event.frame));
            let unit = if self.playing {
                let elapsed = u64::from(event.abs_tick.wrapping_sub(first_tick));
                (elapsed * 24 + u64::from(PPQN) / 2) / u64::from(PPQN)
            } else {
                let elapsed = event.frame.saturating_sub(first_frame);
                (elapsed * u64::from(self.clock.bpm_x100()) * 24 + frame_denominator / 2) / frame_denominator
            };
            let unit = u32::try_from(unit).map_err(|_| "Phrase too long")?;
            let held_group = &mut held[usize::from(event.pitch)];
            if !event.on {
                if let Some(index) = held_group.take() {
                    groups[index].release = groups[index].release.max(unit);
                }
                continue;
            }
            if held_group.is_some() { return Err("Overlapping repeat"); }
            if groups.last().map(|group| group.onset) != Some(unit) {
                if groups.len() == 32 { return Err("32 motif step limit"); }
                groups.push(CaptureMotifGroup { onset: unit, release: unit, voices: Vec::new() });
            }
            let index = groups.len() - 1;
            let voices = &mut groups[index].voices;
            if voices.len() == 8 { return Err("8 voices per step"); }
            if voices.iter().any(|&(pitch, _)| pitch == event.pitch) {
                return Err("Repeats closer than grid");
            }
            voices.push((event.pitch, event.vel));
            *held_group = Some(index);
        }
        if groups.is_empty() { return Err("No recent phrase"); }
        if held.iter().any(Option::is_some) { return Err("Release notes first"); }

        let mut payload = String::from("mr1");
        let mut steps = groups.len();
        for (index, group) in groups.iter().enumerate() {
            let next = groups.get(index + 1).map(|group| group.onset);
            let release = group.release.max(group.onset + 1);
            let duration = next.map_or(release, |onset| release.min(onset)) - group.onset;
            if duration > 1536 { return Err("Phrase too long"); }
            write!(payload, "|{duration:03x}").unwrap();
            for (pitch, velocity) in &group.voices {
                write!(payload, "{pitch:02x}{velocity:02x}").unwrap();
            }
            if let Some(rest) = next.and_then(|onset| onset.checked_sub(release)).filter(|&rest| rest > 0) {
                steps += 1;
                if steps > 32 { return Err("32 motif step limit"); }
                if rest > 1536 { return Err("Phrase too long"); }
                write!(payload, "|{rest:03x}").unwrap();
            }
        }
        payload.push('!');
        Ok(payload)
    }
}
