impl Engine {
    /// Decode the existing actor-library payload only on explicit selection.
    /// The template is transient and is never serialized in a Set or Undo blob.
    pub fn generator_user_set(&mut self,message:&str,out:&mut Vec<OutEvent>)->bool {
        self.generator_result=match self.generator_user_checked(message,out) {
            Ok(())=>"Explore saved recipe - Rec saves to an empty clip".into(),Err(error)=>error.into(),
        };
        self.generator_result.starts_with("Explore saved")
    }
    fn generator_user_checked(&mut self,message:&str,out:&mut Vec<OutEvent>)->Result<(),&'static str> {
        let fields:Vec<_>=message.split_whitespace().collect();
        if !matches!(fields.len(),4|5){return Err("Invalid saved recipe request");}
        let track=fields[1].parse::<usize>().ok().filter(|track|*track<NUM_TRACKS&&!self.track_is_drum(*track)).ok_or("Choose a melodic actor track")?;
        if fields[2]=="edit"&&fields.len()==5 {
            if self.generator_library[track].is_none(){
                // Record can adopt the template between two UI polls. Route a
                // control already in flight into that same ordinary overdub.
                if let Some(slot)=self.generator_explore[track].filter(|state|state.take.is_some()&&self.recording&&self.records_track(track)).and_then(|state|state.source){
                    if self.generator_preview_set(&format!("gpreview {track} {slot} {} {}",fields[3],fields[4]),out){return Ok(());}
                }
                return Err("Choose a saved generator recipe");
            }
            let field=fields[3].parse::<usize>().ok().filter(|field|*field<8).ok_or("Invalid generator control")?;
            let value=fields[4].parse::<u8>().ok().filter(|value|*value<=127).ok_or("Invalid generator value")?;
            let state=self.generator_explore[track].as_mut().ok_or("Start recipe exploration first")?;
            if !state.current.set_valid(field,value){return Err("Choose a style for this actor");}
            state.touched|=1<<field;state.restore_pending&=!(1<<field);
            state.desired.set(field,value);
            return Ok(());
        }
        if fields.len()!=4||!matches!(fields[2],"comp"|"bass"){return Err("Invalid saved recipe actor");}
        if self.part_recording_busy()&&self.records_track(track){return Err("Finish this actor take first");}
        let part=crate::part_load::prepare_part("user",fields[3])?;
        crate::generator::library_valid(&part.clip,&part.lanes.labels)?;
        let config=part.clip.generator.unwrap();
        if config.bass()!=(fields[2]=="bass"){return Err("Saved recipe belongs to another actor");}
        self.generator_start_part(track,part,out);Ok(())
    }
    fn generator_start_part(&mut self,track:usize,part:crate::part_load::PreparedPart,out:&mut Vec<OutEvent>) {
        let config=part.clip.generator.unwrap();
        self.generator_cancel_track(track,out);self.flush_track_gates(track,out);
        self.generator_restore[track]=self.recipe_seen[track].or(self.recipe_bases[track]);
        let current=config.at(&part.clip,&part.lanes.labels,0);
        self.generator_library[track]=Some(part);
        self.generator_explore[track]=Some(crate::generator::Explore{track,desired:current,current,take:None,destination:None,source:None,touched:0,restore_pending:0});
        out.push(OutEvent::RecipeCapture{track:track as u8});
    }
    /// Fork a reproducible recipe through the existing transient library owner.
    /// The original clip and template seed remain untouched until ordinary Record.
    pub fn generator_variation_set(&mut self,message:&str,out:&mut Vec<OutEvent>)->bool {
        self.generator_result=match self.generator_variation_checked(message,out) {
            Ok(())=>"Variation audition - Rec saves to an empty clip".into(),Err(error)=>error.into(),
        };
        self.generator_result.starts_with("Variation audition")
    }
    fn generator_variation_checked(&mut self,message:&str,out:&mut Vec<OutEvent>)->Result<(),&'static str> {
        let fields:Vec<_>=message.split_whitespace().collect();
        if fields.len()!=4{return Err("Invalid variation request");}
        let track=fields[1].parse::<usize>().ok().filter(|track|*track<NUM_TRACKS&&!self.track_is_drum(*track)).ok_or("Choose a melodic actor track")?;
        let slot=fields[2].parse::<usize>().ok().filter(|slot|*slot<CLIPS_PER_TRACK).ok_or("Invalid actor clip")?;
        let seed=fields[3].parse::<u16>().ok().filter(|seed|*seed>0).ok_or("Invalid variation seed")?;
        if self.tracks[track].active_clip!=slot{return Err("Clip changed - retry");}
        if self.part_recording_busy()&&self.records_track(track){return Err("Seed locked during recording");}
        let clip=self.generator_library[track].as_ref().map_or(&self.tracks[track].clips[slot],|part|&part.clip);
        let config=clip.generator.ok_or("Choose a saved generator recipe")?;
        if config.is_euclidean(){return Err("Euclidean rhythms use Rotation instead of Seed");}
        if self.generator_library[track].is_none(){
            let lanes=crate::part_load::PartLanes::from_track(&self.tracks[track]);
            crate::generator::library_valid(clip,&lanes.labels)?;
            let part=crate::part_load::PreparedPart{clip:clip.clone(),lanes};
            self.generator_start_part(track,part,out);
        }
        self.generator_explore[track].as_mut().ok_or("Start recipe exploration first")?.desired.seed=seed;
        Ok(())
    }
    /// Record adopts the complete saved recipe at its first recording tick,
    /// then uses ordinary fixed-length automation overdub. Count-in is transient.
    fn generator_adopt_user(&mut self,track:usize,out:&mut Vec<OutEvent>)->Result<(),&'static str> {
        let part=self.generator_library[track].as_ref().ok_or("Saved recipe unavailable")?;
        let mut clip=part.clip.clone();
        if let (Some(config),Some(state))=(clip.generator.as_mut(),self.generator_explore[track]){config.seed=state.desired.seed;}
        let lanes=crate::part_load::remap_part_lanes(&mut clip,&part.lanes,&self.tracks[track])?;
        let slot=self.generator_explore[track].and_then(|state|state.destination).ok_or("Recording destination missing")?;
        self.flush_track_gates(track,out);
        if let Some(base)=self.generator_restore[track]{self.recipe_bases[track].get_or_insert(base);}
        let target=&mut self.tracks[track];
        target.clips[slot]=clip;target.lane_label=lanes.labels;target.lane_assigned=lanes.assigned;target.lane_base=lanes.bases;
        target.last_auto_step=-1;target.auto_cur=[-1;8];
        let state=self.generator_explore[track].as_mut().unwrap();state.source=Some(slot);state.take=Some(slot);
        self.generator_restore[track]=self.tracks[track].clips[slot].recipe.as_ref().map(|recipe|recipe.settings);
        self.generator_library[track]=None;self.rec_empty_start=false;self.dirty=true;
        out.push(OutEvent::RecipeLanes{track:track as u8});Ok(())
    }

    pub fn generator_exploring(&self,track:usize)->bool {self.generator_explore.get(track).is_some_and(Option::is_some)}
    pub fn generator_free(&self,track:usize)->bool {self.generator_explore.get(track).copied().flatten().is_some_and(|state|state.source.is_none())}
    pub fn generator_owns(&self,track:usize)->bool {
        self.generator_exploring(track)||self.tracks.get(track).and_then(|target|target.playing()).is_some_and(|clip|clip.generator.is_some())
    }
    pub fn generator_mask(&self)->u16 {(0..NUM_TRACKS).filter(|track|self.generator_exploring(*track)||(self.playing&&(self.generator_owns(*track)||self.tracks[*track].playing().is_some_and(|clip|clip.recipe.as_ref().is_some_and(|recipe|matches!(recipe.name.as_str(),"Comp-Generator"|"Bass-Generator"|"Bass-Cloud"|"Follower-Cloud")))))).fold(0,|mask,track|mask|(1<<track))}
    pub fn generator_settings(&self,track:usize)->Option<crate::part_settings::Settings> {
        if let Some(part)=&self.generator_library[track]{return part.clip.recipe.as_ref().map(|recipe|recipe.settings);}
        self.generator_explore[track].and_then(|state|self.generator_restore[track].map(|settings|if state.source.is_none(){state.current.settings(settings)}else{settings}))
    }
    pub fn generator_info(&self,track:usize)->String {
        let Some(target)=self.tracks.get(track) else {return "error:Invalid track".into();};
        let clip=target.active();
        let step=if self.playing&&target.playing_slot==Some(target.active_clip) {(target.pos_tick/TICKS_PER_STEP) as u16}else{clip.loop_start_steps};
        let mut config=clip.generator.map(|config|config.at(clip,&target.lane_label,step)).unwrap_or_default();
        let state=self.generator_explore[track].filter(|state|state.source.is_none_or(|slot|slot==target.active_clip&&clip.generator.is_some()));
        if let Some(state)=state {
            if self.generator_library[track].is_some(){config=Self::generator_override(state.current,state.desired,state.touched);config.seed=state.desired.seed;}else if state.source.is_none(){config=state.desired;}else{config=Self::generator_override(config,state.desired,state.touched);}
        }
        let mode=if let Some(state)=state {if self.recording&&self.records_track(track){if state.source.is_some(){"Overdub"}else{"Recording"}}else if state.source.is_some(){"Preview"}else{"Exploring"}}
            else if target.active().generator.is_some(){"Recorded"}else{"Off"};
        // Observe the last evaluated grid position, including swing and clip
        // speed. The display never extrapolates a second transport clock.
        let visual=if mode!="Off"&&config.is_euclidean() {
            let free=state.is_some_and(|state|state.source.is_none());
            let observed=self.generator_visuals[track].filter(|(slot,_,_)|self.playing&&!target.muted&&(free||*slot==target.active_clip&&target.playing_slot==Some(*slot)));
            let (values,cursor)=observed.map_or((config.visual_values(),-1),|(_,values,phase)|(values,((phase>>values[3])%values[1] as u64) as i32));
            format!("{} {} {} {} {} {} {} {}",values[0],values[1],values[2],values[3],cursor,values[4],values[5],values[6])
        }else{String::new()};
        let mut info=format!("{}|{}|{}|{}|{}|{}",mode,target.active_clip,config.wire(),self.generator_result,self.generator_record_track().map_or(-1,|owner|owner as i32),u8::from(self.generator_library[track].is_some()));
        if !visual.is_empty(){info.push('|');info.push_str(&visual);}info
    }
    /// Audition commands never enter the edit/dirty/Undo path.
    pub fn generator_explore_set(&mut self,message:&str,out:&mut Vec<OutEvent>)->bool {
        let fields:Vec<_>=message.split_whitespace().collect();
        if fields.len()==2&&fields[1]=="off" {self.generator_cancel(out);return true;}
        if fields.len()==3&&fields[2]=="off" {
            let Some(track)=fields[1].parse::<usize>().ok().filter(|track|*track<NUM_TRACKS) else{return false;};
            self.generator_cancel_track(track,out);return true;
        }
        if !matches!(fields.len(),6|11|13|14) {self.generator_result="Invalid generator".into();return false;}
        let Some(track)=fields[1].parse::<usize>().ok().filter(|track|*track<NUM_TRACKS&&!self.track_is_drum(*track)) else {self.generator_result="Choose a melodic actor track".into();return false;};
        let Some(config)=crate::generator::Config::parse(&fields[2..].join(" ")) else {return false;};
        if self.generator_library[track].is_some(){self.generator_result="Stop saved recipe before choosing a stock source".into();return false;}
        if self.part_recording_busy()&&self.records_track(track) {
            let Some(state)=self.generator_explore[track].as_mut() else {self.generator_result="Finish recording first".into();return false;};
            if config.seed!=state.desired.seed {self.generator_result="Seed locked during recording".into();return false;}
            if !state.current.accepts_style(config.style){self.generator_result="Finish this actor take first".into();return false;}
            state.desired=config;return true;
        }
        if self.tracks[track].active().generator.is_some(){self.generator_result="Use the recorded clip controls".into();return false;}
        if let Some(state)=self.generator_explore[track].as_mut() {if !state.current.accepts_style(config.style){self.generator_result="Stop this track before changing actor".into();return false;}state.desired=config;return true;}
        self.generator_cancel_track(track,out);
        self.flush_track_gates(track,out);
        self.generator_restore[track]=self.recipe_seen[track].or(self.recipe_bases[track]);
        self.generator_explore[track]=Some(crate::generator::Explore {track,desired:config,current:config,take:None,destination:None,source:None,touched:config.mask(),restore_pending:0});
        self.generator_result="Explore - Rec saves to an empty clip".into();
        out.push(OutEvent::RecipeCapture{track:track as u8});true
    }
    fn generator_override(mut base:crate::generator::Config,values:crate::generator::Config,mask:u8)->crate::generator::Config {
        for (field,value) in values.values().iter().enumerate() {if mask&(1<<field)!=0 {base.set(field,*value);}}
        base
    }
    /// Audition one control against a recorded source without editing its lanes.
    pub fn generator_preview_set(&mut self,message:&str,out:&mut Vec<OutEvent>)->bool {
        let fields:Vec<_>=message.split_whitespace().collect();
        if !matches!(fields.len(),3|5){return false;}
        let Some(track)=fields[1].parse::<usize>().ok().filter(|track|*track<NUM_TRACKS) else{return false;};
        let Some(slot)=fields[2].parse::<usize>().ok().filter(|slot|*slot<CLIPS_PER_TRACK) else{return false;};
        let target=&self.tracks[track];
        let Some(config)=target.clips[slot].generator else {self.generator_result="Select a recorded generator clip".into();return false;};
        if target.active_clip!=slot {self.generator_result="Clip changed".into();return false;}
        if self.playing&&target.playing_slot!=Some(slot) {self.generator_result="Play the selected actor clip first".into();return false;}
        let same=self.generator_explore[track].is_some_and(|state|state.source==Some(slot));
        let adopting=self.generator_explore[track].is_none()&&self.records_track(track)&&self.joint_record_mask==0&&!self.source_routes[track].enabled;
        if self.part_recording_busy()&&self.records_track(track)&&!same&&!adopting {self.generator_result="Finish recording first".into();return false;}
        let edit=if fields.len()==5 {
            let Some(field)=fields[3].parse::<usize>().ok().filter(|field|*field<8) else{return false;};
            let Some(value)=fields[4].parse::<u8>().ok().filter(|value|config.set_valid(field,*value)) else{return false;};
            if !config.set_valid(field,value){self.generator_result="Choose a style for this actor".into();return false;}
            Some((field,value))
        }else{None};
        if !same {
            self.generator_cancel_track(track,out);
            let target=&self.tracks[track];let clip=&target.clips[slot];
            let step=if self.playing {(target.pos_tick/TICKS_PER_STEP) as u16}else{clip.loop_start_steps};
            let current=config.at(clip,&target.lane_label,step);
            self.generator_restore[track]=clip.recipe.as_ref().map(|recipe|recipe.settings).or(self.recipe_bases[track]);
            self.generator_explore[track]=Some(crate::generator::Explore {track,desired:current,current,take:None,destination:if self.part_recording_busy()&&self.records_track(track){Some(slot)}else{None},source:Some(slot),touched:0,restore_pending:0});
        }
        if let Some((field,value))=edit {
            let state=self.generator_explore[track].as_mut().unwrap();state.touched|=1<<field;state.restore_pending&=!(1<<field);
            state.desired.set(field,value);
        }
        self.generator_result="Preview - Record captures changes".into();true
    }
    /// Resume saved curves in place. This never edits a clip, restarts its clock,
    /// flushes a held gate, or changes the other actor's recording ownership.
    pub fn generator_follow_set(&mut self,message:&str)->bool {
        self.generator_result=match self.generator_follow_checked(message) {
            Ok(())=>"Restore saved controls: step / bar".into(),Err(error)=>error.into(),
        };
        self.generator_result.starts_with("Restore saved")
    }
    fn generator_follow_checked(&mut self,message:&str)->Result<(),&'static str> {
        let fields:Vec<_>=message.split_whitespace().collect();
        if fields.len()!=3{return Err("Invalid Restore request");}
        let track=fields[1].parse::<usize>().ok().filter(|track|*track<NUM_TRACKS).ok_or("Invalid actor track")?;
        let slot=fields[2].parse::<usize>().ok().filter(|slot|*slot<CLIPS_PER_TRACK).ok_or("Invalid actor clip")?;
        let target=&self.tracks[track];
        if target.active_clip!=slot{return Err("Clip changed - retry");}
        if self.part_recording_busy()&&self.records_track(track){return Err("Finish this actor take first");}
        let library=self.generator_library[track].as_ref();
        let Some(state)=self.generator_explore[track].as_ref() else {
            return if target.active().generator.is_some(){Ok(())}else{Err("Explore a saved recipe first")};
        };
        if state.source.is_none()&&library.is_none(){return Err("Restore needs a saved recipe");}
        if state.source.is_some_and(|source|source!=slot||target.active().generator.is_none()||self.playing&&target.playing_slot!=Some(source)) {
            return Err("Clip changed - retry");
        }
        let stopped_base=if !self.playing {
            let (clip,labels)=library.map_or((target.active(),&target.lane_label),|part|(&part.clip,&part.lanes.labels));
            clip.generator.map(|config|config.at(clip,labels,clip.loop_start_steps))
        }else{None};
        let state=self.generator_explore[track].as_mut().unwrap();
        if let Some(part)=library{state.desired.seed=part.clip.generator.unwrap().seed;}
        if let Some(base)=stopped_base {state.touched=0;state.restore_pending=0;state.current=base;state.desired=base;}
        else {state.restore_pending|=state.touched;}
        Ok(())
    }
    /// Recording is owned by the ordinary recorder, never by the browsed actor.
    pub fn generator_record_track(&self)->Option<usize> {
        (self.part_recording_busy()&&self.generator_exploring(self.rec_track)).then_some(self.rec_track)
    }
    fn generator_check_target(&mut self,out:&mut Vec<OutEvent>) {
        for track in 0..NUM_TRACKS {
            let changed=self.generator_explore[track].is_some_and(|state| {
                let target=&self.tracks[track];
                state.destination.is_some_and(|slot|target.active_clip!=slot||
                    (self.recording&&self.records_track(track)&&target.playing_slot!=Some(slot))) ||
                state.source.is_some_and(|slot|target.active_clip!=slot||
                    (self.playing&&self.count_in_left==0&&target.playing_slot!=Some(slot))||target.clips[slot].generator.is_none())
            });
            if changed {self.generator_cancel_track(track,out);self.generator_result="Preview ended: clip changed".into();}
            else if self.recording&&self.records_track(track)&&self.generator_library[track].is_some(){
                if let Err(error)=self.generator_adopt_user(track,out){self.generator_cancel_track(track,out);self.generator_result=error.into();}
            }
        }
    }
    pub fn generator_cancel(&mut self,out:&mut Vec<OutEvent>) {
        for track in 0..NUM_TRACKS {self.generator_cancel_track(track,out);}
    }
    pub fn generator_cancel_track(&mut self,track:usize,out:&mut Vec<OutEvent>) {
        self.generator_visuals[track]=None;
        if let Some(state)=self.generator_explore[track].take() {
            if self.part_recording_busy()&&self.records_track(track) {if self.pending_rec {self.tracks[track].queued_slot=None;}self.recording=false;self.pending_rec=false;self.count_in_left=0;}
            self.flush_track_gates(track,out);
            self.generator_finish_take(state);
            self.cloud_operation_cancels|=1<<track;self.cloud_operation_starts&=!(1<<track);
            self.clouds[track]=Default::default();
            self.generator_library[track]=None;
            self.recipe_tick(out);
        }
    }
    fn generator_finish_take(&mut self,state:crate::generator::Explore) {
        if state.source.is_some(){return;}
        if let Some(slot)=state.take {
            let clip=&mut self.tracks[state.track].clips[slot];
            if let Some(config)=clip.generator {clip.length_steps=(config.end.max(1).div_ceil(crate::TICKS_PER_BAR)*16).min(256) as u16;}
        }
    }
    /// Validate before the normal Record command creates or arms a destination.
    fn generator_prepare_record(&mut self,track:usize)->bool {
        let Some(state)=self.generator_explore.get(track).copied().flatten() else {return true;};
        if self.generator_settings(state.track).is_some_and(|settings|!settings.mapped()) {self.generator_result="Actor needs mapped input".into();return false;}
        let track=&self.tracks[state.track];
        let clip=track.active();
        if let Some(slot)=state.source {
            if slot!=track.active_clip||clip.generator.is_none() {self.generator_result="Clip changed".into();return false;}
            if state.current.labels().iter().enumerate().any(|(field,label)|!state.current.optional_control(field)&&!(0..8).any(|lane|track.lane_assigned[lane]&&track.lane_label[lane]==*label)) {
                self.generator_result="Generator automation lanes missing".into();return false;
            }
        }else if clip.exists() {self.generator_result="Choose an empty actor clip".into();return false;}
        if self.source_routes[state.track].enabled {self.generator_result="Set actor sources to Own before recording".into();return false;}
        if let Some(part)=&self.generator_library[state.track]{
            let mut clip=part.clip.clone();
            if let Err(error)=crate::part_load::remap_part_lanes(&mut clip,&part.lanes,track){self.generator_result=error.into();return false;}
        }
        let required:Vec<_>=state.current.labels().iter().enumerate().filter(|(field,label)|state.source.is_none()&&self.generator_library[state.track].is_none()||!state.current.optional_control(*field)||state.touched&(1<<field)!=0||track.lane_label.iter().any(|name|name==**label)).map(|(_,label)|*label).collect();
        let available=(0..8).filter(|lane|!track.lane_assigned[*lane]&&track.clips.iter().all(|clip|clip.locks.iter().all(|lock|lock.lane as usize!=*lane))||required.contains(&track.lane_label[*lane].as_str())).count();
        if available<required.len() {self.generator_result="Generator automation lanes needed".into();return false;}
        self.generator_explore[state.track].as_mut().unwrap().destination=Some(track.active_clip);
        self.generator_result="Recording armed".into();true
    }
    fn generator_capture_tick(&mut self,track:usize,slot:usize,pos:u32,out:&mut Vec<OutEvent>) {
        let Some(mut state)=self.generator_explore[track] else {return;};
        if !self.recording||!self.records_track(track) {return;}
        if state.source.is_some() {
            state.take=Some(slot);self.generator_explore[track]=Some(state);
            if pos%TICKS_PER_STEP==0 {
                match self.generator_overdub_step(track,slot,(pos/TICKS_PER_STEP) as u16,state) {
                    Ok(changed)=>self.dirty|=changed,
                    Err(error)=>{self.generator_cancel_track(track,out);self.generator_result=error.into();}
                }
            }
            return;
        }
        if state.take.is_none() {
            let available=(0..8).filter(|lane|!self.tracks[track].lane_assigned[*lane]||state.current.labels().contains(&self.tracks[track].lane_label[*lane].as_str())).count();
            if available<state.current.labels().len() {self.recording=false;self.generator_result="Generator automation lanes needed".into();return;}
            state.take=Some(slot);self.generator_explore[track]=Some(state);
            let clip=&mut self.tracks[track].clips[slot];
            clip.generator=Some(state.current);
            clip.input_key=crate::follower_input::InputKey::new(0,1);
            clip.recipe=Some(crate::clip_recipe::Recipe {name:state.current.recipe_name().into(),settings:state.current.settings(self.generator_restore[track].unwrap_or_else(crate::part_settings::Settings::comp)),gate:100});
            if let Some(base)=self.generator_restore[track] {self.recipe_bases[track].get_or_insert(base);}
            for (field,label) in state.current.labels().iter().enumerate() {
                let lane=(0..8).find(|lane|self.tracks[track].lane_assigned[*lane]&&self.tracks[track].lane_label[*lane]==*label)
                    .or_else(||(0..8).find(|lane|!self.tracks[track].lane_assigned[*lane])).unwrap();
                self.auto_label(track,lane,label);
                self.tracks[track].clips[slot].set_lock(lane as u8,0,state.current.values()[field]);
            }
            self.dirty=true;
        }
        if state.take!=Some(slot) {return;}
        if let Some(config)=&mut self.tracks[track].clips[slot].generator {config.end=config.end.max(pos+1);self.dirty=true;}
        if pos%TICKS_PER_STEP!=0 {return;}
        let step=(pos/TICKS_PER_STEP) as u16;
        for (field,label) in state.current.labels().iter().enumerate() {
            let Some(lane)=self.tracks[track].lane_label.iter().position(|name|name==label) else {self.generator_result="Generator lane removed".into();continue;};
            let value=state.current.values()[field];
            let clip=&self.tracks[track].clips[slot];
            let old=clip.generator.unwrap().at(clip,&self.tracks[track].lane_label,step).values()[field];
            if old!=value {if self.tracks[track].clips[slot].locks.len()>=crate::clip::MAX_LOCKS&&self.tracks[track].clips[slot].lock_at(lane as u8,step).is_none(){self.recording=false;self.generator_result="Automation capacity reached".into();return;}self.tracks[track].clips[slot].set_lock(lane as u8,step,value);self.dirty=true;}
        }
    }
    /// Replace only the visited control interval and restore its old curve at
    /// the next boundary. All edits and optional legacy-lane additions are
    /// preflighted before any writes; unrelated lanes are never reassigned.
    fn generator_overdub_step(&mut self,track:usize,slot:usize,step:u16,state:crate::generator::Explore)->Result<bool,&'static str> {
        let target=&self.tracks[track];let clip=&target.clips[slot];
        let config=clip.generator.ok_or("Generator clip removed")?;
        let mut edits:[Option<(u8,u16,Option<u8>)>;24]=[None;24];let mut count=0;
        let mut labels:[Option<(usize,&str)>;3]=[None;3];let mut added_labels=0;
        for (field,label) in state.current.labels().iter().enumerate() {
            if state.touched&(1<<field)==0||(state.current.bar_control(field)&&step%16!=0&&step!=clip.loop_start_steps){continue;}
            let existing=(0..8).find(|lane|target.lane_assigned[*lane]&&target.lane_label[*lane]==*label);
            let lane=if let Some(lane)=existing{lane}else{
                if !config.optional_control(field){return Err("Generator automation lane removed");}
                let lane=(0..8).find(|lane|!target.lane_assigned[*lane]&&target.clips.iter().all(|clip|clip.locks.iter().all(|lock|lock.lane as usize!=*lane))&&!labels.iter().flatten().any(|(used,_)|used==lane)).ok_or("Generator automation lanes needed")?;
                labels[added_labels]=Some((lane,*label));added_labels+=1;
                lane
            } as u8;
            let initialize=config.optional_control(field)&&!clip.locks.iter().any(|lock|lock.lane==lane);
            if initialize&&step!=clip.loop_start_steps {edits[count]=Some((lane,clip.loop_start_steps,Some(config.values()[field])));count+=1;}
            let value=state.current.values()[field];
            let previous=if step==clip.loop_start_steps {config.values()[field]}else{crate::generator::lane_value(clip,lane,step-1,config.values()[field])};
            let current=(previous!=value||initialize&&step==clip.loop_start_steps).then_some(value);
            if clip.lock_at(lane,step)!=current {edits[count]=Some((lane,step,current));count+=1;}
            let next=if state.current.bar_control(field) {(step/16+1)*16}else{step+1};
            if next<clip.loop_start_steps+clip.length_steps&&clip.lock_at(lane,next).is_none() {
                let restore=config.at(clip,&target.lane_label,next).values()[field];
                if restore!=value {edits[count]=Some((lane,next,Some(restore)));count+=1;}
            }
        }
        let added=edits.iter().flatten().filter(|(lane,step,value)|value.is_some()&&clip.lock_at(*lane,*step).is_none()).count();
        let removed=edits.iter().flatten().filter(|(_,_,value)|value.is_none()).count();
        if clip.locks.len()+added-removed>crate::clip::MAX_LOCKS {return Err("Automation capacity reached");}
        for (lane,label) in labels.into_iter().flatten(){self.auto_label(track,lane,label);}
        let clip=&mut self.tracks[track].clips[slot];
        for (lane,step,value) in edits.into_iter().flatten() {
            if let Some(value)=value {clip.set_lock(lane,step,value);}else{clip.locks.retain(|lock|lock.lane!=lane||lock.step!=step);}
        }
        Ok(count>0)
    }
    /// Resolve preview controls at a supplied musical phase without advancing
    /// clocks or recording. The same projection is used by Own and donor attacks.
    fn generator_preview_at(&self,track:usize,slot:usize,pos:u32,mut state:crate::generator::Explore)->crate::generator::Explore {
        let clip=&self.tracks[track].clips[slot];
        let template=self.generator_library[track].as_ref();
        let loop_start=clip.loop_start_ticks();
        let mut accepted=state.current;
        let boundaries=if pos%TICKS_PER_STEP==0 {state.current.step_mask()}else{0}
            | if pos%crate::TICKS_PER_BAR==0||(state.source.is_some()&&pos==loop_start) {4}else{0};
        let released=state.restore_pending&boundaries;
        state.touched&=!released;state.restore_pending&=!released;
        if pos%TICKS_PER_STEP==0 {accepted=Self::generator_override(accepted,state.desired,accepted.step_mask());}
        if pos%crate::TICKS_PER_BAR==0||(state.source.is_some()&&pos==loop_start) {accepted.style=state.desired.style;accepted.seed=state.desired.seed;}
        // Only an active saved-source preview consumes a base on each tick.
        // Ordinary recipe playback reads its curves below at the swung
        // attack, so resolving them here would scan the same locks unused.
        state.current=if let Some(part)=template {
            let mut base=part.clip.generator.unwrap().at(&part.clip,&part.lanes.labels,(pos/TICKS_PER_STEP) as u16);
            base.seed=accepted.seed;
            Self::generator_override(base,accepted,state.touched)
        }else if state.source.is_some() {
            let base=clip.generator.unwrap().at(clip,&self.tracks[track].lane_label,(pos/TICKS_PER_STEP) as u16);
            Self::generator_override(base,accepted,state.touched)
        }else{accepted};
        state
    }
    /// Retain one owner for recipe gate scaling, Bass articulation, generated
    /// releases and Cloud observation, regardless of the selected rhythm clock.
    fn generator_emit_note(&mut self,track:usize,slot:usize,mut note:crate::clip::Note,
        config:crate::generator::Config,gate_override:Option<u32>,clock_track:usize,out:&mut Vec<OutEvent>) {
        if let Some(part)=&self.generator_library[track]{if let Some(recipe)=&part.clip.recipe{note.gate=((note.gate as u64*recipe.gate as u64)/100).clamp(1,u32::MAX as u64) as u32;}}
        if config.bass() {
            let mut index=0;
            while index<self.gates.len() {
                if self.gates[index].track==track as u8&&self.gates[index].generated {
                    out.push(self.gates.remove(index).off_event());
                }else{index+=1;}
            }
        }
        self.generator_emitting=true;
        let observed=note.clone();let before=out.len();
        self.emit_clip_note(track,track,slot,note,gate_override,None,Default::default(),config.is_cloud()||gate_override.is_some(),clock_track,out);
        if config.is_cloud()&&out[before..].iter().any(|event|matches!(event,OutEvent::NoteOn{..})) {self.cloud_observe(track,&observed);}
        self.generator_emitting=false;
    }
    /// Called by the existing per-track clock, sharing its gate countdown and
    /// emit_clip_note ownership. Return accepted source rhythm before actor
    /// rendering, so the clip clock can merge it with authored attacks once.
    /// No plan building, second generator evaluation or catalog parsing on ticks.
    fn generator_tick(&mut self,track:usize,out:&mut Vec<OutEvent>)->Option<crate::source_route::RhythmAttack> {
        if !self.generator_owns(track)||self.tracks[track].muted {return None;}
        if self.generator_exploring(track)&&self.generator_settings(track).is_some_and(|settings|!settings.mapped()) {
            self.generator_result="Actor needs Relative or Closest Split mapping".into();return None;
        }
        let slot=self.tracks[track].playing_slot.unwrap_or(self.tracks[track].active_clip);
        if self.generator_explore[track].is_some_and(|state|state.take.is_some_and(|take|take!=slot||self.tracks[track].clips[take].generator.is_none())) {
            self.generator_cancel_track(track,out);self.generator_result="Recording ended: clip changed".into();return None;
        }
        let recording=self.recording&&self.records_track(track);
        let free=self.generator_free(track)&&!recording;
        let free_end=self.generator_library[track].as_ref().map_or(crate::TICKS_PER_BAR*4,|part|part.clip.length_ticks());
        let pos=if free {self.master_tick.saturating_sub(1) as u32%free_end} else {self.tracks[track].pos_tick};
        if let Some(state)=self.generator_explore[track] {
            self.generator_explore[track]=Some(self.generator_preview_at(track,slot,pos,state));
        }
        self.cloud_capture(track,slot,pos);
        self.generator_capture_tick(track,slot,pos,out);
        // At most sixteen grid positions; only one can fire at this tick.
        let clip=&self.tracks[track].clips[slot];
        let (start,end,snum,sden)=if free {(0,free_end,1,1)}else{(clip.loop_start_ticks(),clip.loop_end_ticks(),clip.scale_num,clip.scale_den)};
        let bar=pos/crate::TICKS_PER_BAR*16;
        let mut source_duration:Option<crate::source_route::RhythmAttack>=None;
        for local in 0..16 {
            let step=(bar+local) as u16;
            let tick=step as u32*TICKS_PER_STEP;
            if tick<start||tick>=end {continue;}
            let fire=(tick+self.swing_delay(step,snum,sden)).min(end-1);
            if fire!=pos {continue;}
            let config=if let Some(state)=self.generator_explore[track] {state.current}
                else {let clip=&self.tracks[track].clips[slot];clip.generator.unwrap().at(clip,&self.tracks[track].lane_label,step)};
            let phase=if free&&self.generator_library[track].is_none(){self.master_tick.saturating_sub(1)/TICKS_PER_STEP as u64}else{step as u64};
            self.generator_visuals[track]=config.is_euclidean().then_some((slot,config.visual_values(),phase));
            let generated=if config.is_cloud(){self.cloud_notes(track,slot,step,config,free)}else{[config.note_at(step,phase),None,None,None]};
            for note in generated.into_iter().flatten() {
                crate::source_route::RhythmAttack::accept(&mut source_duration,note.pitch,note.gate);
                if self.generator_rhythm_following(track)&&!self.generator_rhythm_own(track) {continue;}
                self.generator_emit_note(track,slot,note,config,None,track,out);
            }
        }
        source_duration
    }
    pub fn generator_bake(&mut self,message:&str,out:&mut Vec<OutEvent>) {
        self.generator_result=match self.generator_bake_checked(message,out){Ok(())=>"Baked - Undo available".into(),Err(error)=>error.into()};
    }
    fn generator_bake_checked(&mut self,message:&str,out:&mut Vec<OutEvent>)->Result<(),&'static str> {
        let fields:Vec<_>=message.split_whitespace().collect();
        if fields.len()!=3 {return Err("Invalid Bake target");}
        let track=fields[1].parse::<usize>().map_err(|_|"Invalid track")?;
        let slot=fields[2].parse::<usize>().map_err(|_|"Invalid clip")?;
        if self.part_recording_busy()||self.generator_exploring(track){return Err("Stop exploring or recording first");}
        let target=self.tracks.get(track).ok_or("Invalid track")?;
        if slot!=target.active_clip{return Err("Clip changed");}
        let clip=target.clips.get(slot).ok_or("Invalid clip")?;
        let config=clip.generator.ok_or("Record a generator take first")?;
        if !config.is_cloud()&&self.source_routes[track].enabled&&self.source_routes[track].rhythm.is_some_and(|source|source!=crate::source_route::ClipRef{track,slot}) {
            return Err("Turn Source Weaving off before Bake");
        }
        if self.humanize.time_active(track)||(self.humanize.tracks&(1<<track)!=0&&self.humanize.velocity>0)
            ||self.hb_rhythm[track].enabled()||!clip.operation_intervals.is_empty()||!clip.grid_gates.is_empty()||!clip.trigs.is_empty() {
            return Err("Bake needs Humanize and clip rhythm operations off");
        }
        let mut baked=clip.clone();
        let mut generated:Vec<_>=(clip.loop_start_steps..clip.loop_start_steps+clip.length_steps)
            .flat_map(|step|{let accepted=config.at(clip,&target.lane_label,step);if accepted.is_cloud(){crate::cloud::notes(accepted,step,&clip.cloud_points,clip.cloud_field&&step>=clip.cloud_field_start)}else{accepted.note(step).into_iter().collect()}}).collect();
        // Materialize the recipe's gate scale once, before Bass's next-attack
        // cutoff. Keeping the scale on the baked clip would shorten it twice.
        let gate_scale=clip.recipe.as_ref().map_or(100,|recipe|recipe.gate) as u64;
        for note in generated.iter_mut().chain(baked.notes.iter_mut()) {
            note.gate=((note.gate as u64*gate_scale)/100).clamp(1,u32::MAX as u64) as u32;
        }
        if let Some(recipe)=&mut baked.recipe{recipe.gate=100;}
        if config.bass()&&!generated.is_empty() {
            let end=clip.loop_end_ticks();let span=end-clip.loop_start_ticks();
            let fire:Vec<_>=generated.iter().map(|note|(note.tick+self.swing_delay(note.step,clip.scale_num,clip.scale_den)).min(end-1)).collect();
            let count=generated.len();
            for (index,note) in generated.iter_mut().enumerate() {
                let next=if index+1<count {fire[index+1]}else{fire[0]+span};
                note.gate=note.gate.min(next.saturating_sub(fire[index]).max(1));
            }
        }
        if config.bass(){generated.extend(std::mem::take(&mut baked.notes));baked.notes=generated;}else{baked.notes.extend(generated);}
        for lane in 0..8 {
            if !target.lane_assigned[lane]||crate::generator::internal(&target.lane_label[lane]) {continue;}
            for note in &baked.notes {
                if clip.lock_at(lane as u8,note.step).is_some(){continue;}
                let value=crate::generator::lane_value(clip,lane as u8,note.step,target.lane_base[lane]);
                if baked.locks.len()>=crate::clip::MAX_LOCKS {return Err("Bake exceeds automation capacity");}
                baked.locks.push(crate::clip::Lock {lane:lane as u8,step:note.step,val:value});
            }
        }
        baked.generator=None;baked.cloud_points.clear();baked.cloud_field=false;baked.cloud_field_start=0;
        // Internal controls are consumed by the recipe, never sent to a synth.
        baked.locks.retain(|lock|!crate::generator::internal(&target.lane_label[lock.lane as usize]));
        self.flush_track_gates(track,out);
        self.tracks[track].clips[slot]=baked;
        self.free_unused_lanes(track);
        self.dirty=true;Ok(())
    }
}
