/* Production-chain regression: imported input follows changing harmony and
 * recalls settings/automation before playback, including after Set restore. */
static const char *part_baseline="1,1,0,0,2,16,8,0,0,0,0,0,0,0,2,1,2,0,0,100,0,0,0,0,0,0,1,0";
static void load_part_track(int track,const char *kind,const char *choice){
    render(2); /* Set-load/input-context reconciliation precedes UI preview. */
    char info[256],signature[64],result[256],parameter[64];unsigned slot;
    snprintf(parameter,sizeof(parameter),"motif_clip_info_%d",track);
    assert(api->get_param(instance,parameter,info,sizeof(info))>0);
    assert(sscanf(info,"%u,%63[^,]",&slot,signature)==2);
    static char command[40000];
    snprintf(command,sizeof(command),"pload %d %u %s %s %s %s",track,slot,signature,kind,choice,part_baseline);
    set("cmd",command);render(2);
    assert(api->get_param(instance,"part_result",result,sizeof(result))>0);
    if(strncmp(result,"Loaded",6))fprintf(stderr,"part import: %s\n",result);
    assert(!strncmp(result,"Loaded",6));
}
static void load_part(const char *kind,const char *choice){load_part_track(2,kind,choice);}
#ifdef HB_TEST_CLIP_FILL
static void fill_part_track(int track,const char *request){
    char key[80],preview[8192],signature[64],target[128],command[512],result[256];
    snprintf(key,sizeof(key),"fill_preview_%s",request);
    assert(api->get_param(instance,key,preview,sizeof(preview))>0&&strncmp(preview,"error:",6));
    assert(sscanf(preview,"%63[^|]",signature)==1);
    snprintf(key,sizeof(key),"fill_target_%d_0",track);
    assert(api->get_param(instance,key,target,sizeof(target))>0);
    snprintf(command,sizeof(command),"clipfill %d 0 %s %s %s %s own",track,target,request,signature,part_baseline);
    set("cmd",command);render(2);
    assert(api->get_param(instance,"part_result",result,sizeof(result))>0);
    if(strncmp(result,"Filled",6))fprintf(stderr,"library fill: %s\n",result);
    assert(!strncmp(result,"Filled",6));
}
static void check_recent_comp_playback(void){
    sent_on=sent_off=0;memset(duet_balance,0,sizeof(duet_balance));duet_capture=1;
    set("cmd","play");render(100);
    for(int pass=0;pass<2;pass++){
        set("chord_select",pass?"0,2,1,0,1,0,1,12":"0,0,1,0,1,0,1,12");render(100);
        rendered_mask=0;render(1400);
        unsigned triad=pass?((1u<<2)|(1u<<6)|(1u<<9)):((1u<<0)|(1u<<4)|(1u<<7));
        assert(rendered_mask==triad);
    }
    set("cmd","stop");render(16);duet_capture=0;
    assert(sent_on>=12 && sent_on==sent_off);
    for(int pitch=0;pitch<128;pitch++)assert(duet_balance[2][pitch]==0);
    set("chord_select","off");render(8);
}
#endif
static void test_part_library(void){
    set("cmd","stop");render(8);set("chtracks","1");set("ch2:mix","1,0,0,0,0");set("ch0:mix","1,0,0,0,0");
    set("chord_select","off");set("chord_route","3,2,0");
    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 16 0 \n");
    set("ch0:midi_fx1:role","Conductor");set("ch0:midi_fx1:render_channel","Off");
    set("ch0:midi_fx1:master_transpose","C");set("ch0:midi_fx1:follower_explicit_root","C");set("ch0:midi_fx1:follower_scale","Major");
    set("ch2:midi_fx1:render_channel","3");set("ch2:midi_fx1:play_bypass","Off");
    set("cmd","usnap 200");
#ifdef HB_TEST_CLIP_FILL
    fill_part_track(2,"16_1_99_99_0_2");
#else
    load_part("stock","1");
#endif
    set("cmd","ucommit 200");
    set("ch2:midi_fx1:render_velocity_percent","50");
    assert(field_get("ch2:midi_fx1:render_velocity_percent")==50);
    /* Starting transport resets held inputs in the existing renderer. Select
       harmony after Play, as in performance, then retain it for the whole loop. */
    for(int pass=0;pass<2;pass++){
        set("cmd","play");render(100); /* Let any previous harmony finish its opening gate. */
        set("chord_select",pass?"0,2,1,0,1,0,1,12":"0,10,1,0,1,0,1,12");render(8);
        sent_on=sent_off=0;rendered_mask=0;source_velocity_count=0;capture_source_velocity=1;
        render(850);set("cmd","stop");render(16);capture_source_velocity=0;
        assert(source_velocity_count>0);for(int i=0;i<source_velocity_count;i++)assert(source_velocities[i]>0&&source_velocities[i]<=54);
        unsigned expected=pass?((1u<<2)|(1u<<6)|(1u<<9)):((1u<<10)|(1u<<2)|(1u<<5));
        if(sent_on<12||sent_on!=sent_off||rendered_mask!=expected)fprintf(stderr,"comp preset pass %d on=%d off=%d mask=%x expected=%x\n",pass,sent_on,sent_off,rendered_mask,expected);
        assert(sent_on>=12&&sent_on==sent_off&&rendered_mask==expected);
    }
    /* Saving the user entry carries named automation; loading maps its new
       lane immediately, before the UI next refreshes its registry. */
    set("cmd","alabel 2 5 synth:cutoff;abase 2 5 33;aset 2 5 0 91;pshape 2 0 gate 75");
    static char entry[40000],saved[262144];
    assert(api->get_param(instance,"part_export_2",entry,sizeof(entry))>0&&strncmp(entry,"error:",6));
    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 16 0 \n");
#ifdef HB_TEST_CLIP_FILL
    static char library_command[40100];
    snprintf(library_command,sizeof(library_command),"filllibrary 16 %d %s",HB_COMP_STOCK_COUNT,entry);
    char user_request[64];snprintf(user_request,sizeof(user_request),"16_%d_99_99_0_2",HB_COMP_STOCK_COUNT);
    set("cmd",library_command);render(2);fill_part_track(2,user_request);
#else
    load_part("user",entry);
#endif
    set("cmd","play");render(2);
    assert(field_get("ch2:synth:cutoff")==91);
    set("cmd","stop");render(4);
    assert(api->get_param(instance,"persistent_state",saved,sizeof(saved))>0);
    set("ch2:midi_fx1:render_velocity_percent","110");
    set("state",saved);render(4);
    assert(field_get("ch2:midi_fx1:render_velocity_percent")==50);
    char info[256];assert(api->get_param(instance,"part_info_2",info,sizeof(info))>0&&strstr(info,"|75|"));
    set("chord_select","off");render(16);
    puts("Comp library: production mapped playback, harmonic changes, user automation mapping and Set recall pass");

    /* One Comp actor carries both strings through a live conductor change. */
    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 32 0 \n");
    load_part("stock","11");
    set("ch2:midi_fx1:render_channel","3");
    sent_on=sent_off=0;
    memset(duet_balance,0,sizeof(duet_balance));
    memset(routed_channel_on,0,sizeof(routed_channel_on));
    duet_capture=1;capture_register=1;
    set("cmd","play");render(100);
    for(int pass=0;pass<2;pass++){
        set("chord_select",pass?"0,2,1,0,1,0,1,12":"0,0,1,0,1,0,1,12");render(8);
        rendered_mask=0;register_low=128;register_high=-1;
        render(1400);
        unsigned triad=pass?((1u<<2)|(1u<<6)|(1u<<9)):((1u<<0)|(1u<<4)|(1u<<7));
        assert(rendered_mask==triad);
        assert(register_high-register_low>=12);
    }
    set("cmd","stop");render(16);capture_register=0;duet_capture=0;
    assert(sent_on>32 && sent_on==sent_off && routed_channel_on[2]==(unsigned)sent_on);
    for(int pitch=0;pitch<128;pitch++)assert(duet_balance[2][pitch]==0);
    set("chord_select","off");render(8);
    puts("Travis picking: thumb and treble on one channel across C and D major, balanced MIDI releases");
    /* Compare the same Comp phrase and real kick/snare clip with the depth bypassed and enabled. */
    int dry[16],dry_count=0;
    velocity_channel_filter=2;
    for(int pass=0;pass<2;pass++){
        set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ntk 4 0 0\ncl 2 0 32 0 \ncl 4 0 16 0 0:12:36:110:0;48:12:38:90:2\ndrumout 4 1\n");
        load_part("stock","11");
        set("ch2:midi_fx1:render_channel","3");
        char route[192];
        snprintf(route,sizeof(route),"source 2 0 -1 -1 4 0 0 -1 -1 -1 -1 -1 -1 -1 -1 -1 -1 -1 -1 0 0 36 100 0 0 0 0 1 0 0 0 0 0 0 0 %d 2",pass?60:0);
        set("cmd",route);set("cmd","play");render(20);
        set("chord_select","0,0,1,0,1,0,1,12");render(650);
        source_velocity_count=0;capture_source_velocity=1;render(400);capture_source_velocity=0;
        char preview[4096];
        assert(api->get_param(instance,"source_preview_2",preview,sizeof(preview))>0);
        const char *feedback=strstr(preview,"\"rhythm_feedback\":{");
        if(pass){
            unsigned step=0,hits=0,notes=0,softened=0;
            assert(feedback && sscanf(feedback,"\"rhythm_feedback\":{\"step\":%u,\"hits\":%u,\"notes\":%u,\"softened\":%u",
                &step,&hits,&notes,&softened)==4);
            assert(step<16 && hits==1 && (notes&5)==5 && (softened&5)==5 && !(softened&~notes));
        }else assert(!feedback);
        set("cmd","stop");render(16);set("chord_select","off");render(4);
        if(!pass){
            dry_count=source_velocity_count;memcpy(dry,source_velocities,sizeof(dry));
        }else{
            assert(dry_count==source_velocity_count && dry_count>=4);
            /* The second bar starts with a pinch, then an eighth-note answer and the next thumb. */
            for(int note=0;note<2;note++)assert(abs(source_velocities[note]*100-dry[note]*40)<=100);
            assert(abs(source_velocities[2]*100-dry[2]*70)<=100);
            assert(source_velocities[3]==dry[3]);
        }
    }
    velocity_channel_filter=-1;
    puts("Velocity duck: the real kick softens both guitar strings, the snare leaves recovery intact");
    set("state","movy1\nbpm 12000\nlink 0\ntk 1 0 0\ncl 1 0 16 0 \n");
    set("ch1:mix","1,0,0,0,0");set("ch1:midi_fx1:render_channel","2");set("ch1:midi_fx1:play_bypass","Off");
    set("joint_links","0,1,1,-2,-1,0;4,0,0,0,0,0;8,0,0,0,0,0;12,0,0,0,0,0");
    set("chord_route","3,2,0,1");load_part_track(1,"bass","0");
    set("ch1:midi_fx1:render_velocity_percent","50");
    for(int pass=0;pass<2;pass++){
        set("ch1:midi_fx1:travel_map",pass?"Closest Split":"Relative");
        /* The 84-tick opening bass gate ends before beat two at 96 ticks.
           Begin counting in that rest, so no pre-count note-off is included. */
        set("cmd","play");render(156);
        set("chord_select",pass?"0,2,1,0,1,0,1,12":"0,10,1,0,1,0,1,12");render(8);
        sent_on=sent_off=0;rendered_mask=0;source_velocity_count=0;capture_source_velocity=1;
        memset(routed_channel_on,0,sizeof(routed_channel_on));
        render(850);set("cmd","stop");render(16);capture_source_velocity=0;
        unsigned expected=pass?((1u<<2)|(1u<<9)):((1u<<10)|(1u<<5));
        fprintf(stderr,"bass preset mapping %d on=%d off=%d mask=%x expected=%x\n",pass,sent_on,sent_off,rendered_mask,expected);
        assert(sent_on>=4&&sent_on==sent_off&&rendered_mask==expected);
        assert(routed_channel_on[1]==(unsigned)sent_on);
        assert(source_velocity_count>0);for(int index=0;index<source_velocity_count;index++)assert(source_velocities[index]>0&&source_velocities[index]<=54);
    }
    set("cmd","alabel 1 5 synth:cutoff;abase 1 5 33;aset 1 5 0 91;pshape 1 0 gate 60;pshape 1 0 register -12");
    assert(api->get_param(instance,"part_export_1",entry,sizeof(entry))>0&&strncmp(entry,"error:",6));
    set("state","movy1\nbpm 12000\nlink 0\ntk 1 0 0\ncl 1 0 16 0 \n");
    load_part_track(1,"user",entry);set("cmd","play");render(2);
    assert(field_get("ch1:synth:cutoff")==91);set("cmd","stop");render(4);
    assert(api->get_param(instance,"persistent_state",saved,sizeof(saved))>0);
    set("ch1:midi_fx1:render_velocity_percent","110");set("state",saved);render(4);
    assert(field_get("ch1:midi_fx1:render_velocity_percent")==50);
    assert(api->get_param(instance,"part_info_1",info,sizeof(info))>0&&strstr(info,"|-12|60|"));
    set("chord_select","off");render(16);
    puts("Bass library: both mappings, changing harmony, exclusive clip routing, scaled velocity, paired releases and user recall pass");

#ifdef HB_TEST_CLIP_FILL
    set("state","movy1\nbpm 12000\nlink 0\ntk 1 0 0\ncl 1 0 16 0 \n");
    load_part_track(1,"bass","0");load_part_track(2,"stock","1");render(2);
    char fill_preview[8192],fill_target[128],fill_signature[64],fill_command[1024],fill_result[256];
    assert(api->get_param(instance,"fill_preview_1_0_2_0_1_0",fill_preview,sizeof(fill_preview))>0);
    assert(sscanf(fill_preview,"%63[^|]",fill_signature)==1);
    assert(api->get_param(instance,"fill_target_1_0",fill_target,sizeof(fill_target))>0);
    snprintf(fill_command,sizeof(fill_command),"clipfill 1 0 %s 1_0_2_0_1_0 %s %s own",fill_target,fill_signature,part_baseline);
    set("cmd",fill_command);render(2);
    assert(api->get_param(instance,"part_result",fill_result,sizeof(fill_result))>0);
    if(strncmp(fill_result,"Filled",6))fprintf(stderr,"clip fill: %s\n",fill_result);
    assert(!strncmp(fill_result,"Filled",6));
    set("cmd","mute 2 1;play");render(156);
    set("chord_select","0,2,1,0,1,0,1,12");render(8);
    sent_on=sent_off=0;rendered_mask=0;memset(routed_channel_on,0,sizeof(routed_channel_on));
    render(850);set("cmd","stop");render(16);
    assert(sent_on>=4&&sent_on==sent_off&&rendered_mask==((1u<<2)|(1u<<9)));
    assert(routed_channel_on[1]==(unsigned)sent_on);
    set("chord_select","off");render(16);
    puts("Clip Fill: composed bass pitches and comp rhythm render through production HarmonyBus with mapped harmony and paired releases");

    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 16 0 \n");
    load_part("stock","1");
    set("ch2:midi_fx1:render_channel","3");
    set("cmd","mute 2 0;non 3 41 111");render(16);set("cmd","nof 3 41");render(74);
    set("cmd","non 3 43 59");render(28);set("cmd","nof 3 43");render(2);
    char recent_before[2048],recent_after[2048];
    assert(api->get_param(instance,"capture_motif_3",recent_before,sizeof(recent_before))>0);
    assert(strstr(recent_before,"296f") && strstr(recent_before,"2b3b"));
    fill_part_track(2,"2_0_3_8_1_0");
    assert(api->get_param(instance,"capture_motif_3",recent_after,sizeof(recent_after))>0);
    assert(!strcmp(recent_before,recent_after));
    check_recent_comp_playback();
    puts("Recent rhythm: two live taps drive Comp through C and D major with paired releases and reusable Capture");

    /* Compose directly from the catalog with no loaded pitch clip. */
    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 16 0 \n");render(2);
    set("ch2:midi_fx1:render_channel","3");
    set("cmd","mute 2 0;non 3 41 111");render(16);set("cmd","nof 3 41");render(74);
    set("cmd","non 3 43 59");render(28);set("cmd","nof 3 43");render(2);
    assert(api->get_param(instance,"capture_motif_3",recent_before,sizeof(recent_before))>0);
    assert(strstr(recent_before,"296f") && strstr(recent_before,"2b3b"));
    fill_part_track(2,"16_1_3_8_1_0");
    assert(api->get_param(instance,"capture_motif_3",recent_after,sizeof(recent_after))>0);
    assert(!strcmp(recent_before,recent_after));
    check_recent_comp_playback();
    puts("Comp library: recent taps articulate C and D triads directly from Quarters with balanced releases");

    /* One tap articulates a two-voice pinch. Check velocities after HB rendering. */
    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 16 0 \n");render(2);
    set("ch2:midi_fx1:render_channel","3");
    set("cmd","mute 2 0;non 3 41 80");render(24);set("cmd","nof 3 41");render(2);
    fill_part_track(2,"16_11_3_8_1_0_0_0_50");
    set("chord_select","0,0,1,0,1,0,1,12");render(16);
    source_velocity_count=0;velocity_channel_filter=2;capture_source_velocity=1;
    set("cmd","play");render(500);set("cmd","stop");render(16);
    capture_source_velocity=0;velocity_channel_filter=-1;
    assert(source_velocity_count==2);
    assert((source_velocities[0]==91&&source_velocities[1]==86)||
           (source_velocities[0]==86&&source_velocities[1]==91));
    set("chord_select","off");render(8);
    puts("Fill accents: a velocity-80 tap renders the two Travis Pick voices at 91 and 86");

    /* Retrospective pitch reaches the same grain renderer from the controller
       input adapter, even when the source track has no clip. */
    set("state","movy1\nbpm 12000\nlink 0\ntk 2 0 0\ncl 2 0 16 0 \n");
    set("ch3:midi_fx1:role","Follower");set("ch3:midi_fx1:travel_map","Relative");
    set("ch3:midi_fx1:render_channel","Off");render(8);
    set("surface_events","101,3,144,270,60,105,0,-1,0;102,3,144,271,64,75,0,-1,0");
    render(18);
    set("surface_events","103,3,128,271,64,0,0,-1,0;104,3,128,270,60,0,0,-1,0");
    render(42);
    set("surface_events","105,3,144,272,67,97,0,-1,0");render(22);
    set("surface_events","106,3,128,272,67,0,0,-1,0");render(2);
    assert(api->get_param(instance,"capture_motif_3",recent_before,sizeof(recent_before))>0);
    assert(strstr(recent_before,"3c69") && strstr(recent_before,"404b") && strstr(recent_before,"4361"));
    fill_part_track(2,"3_8_2_1_1_3");
    assert(api->get_param(instance,"capture_motif_3",recent_after,sizeof(recent_after))>0);
    assert(!strcmp(recent_before,recent_after));
    check_recent_comp_playback();
    puts("Recent pitch: controller chord and single note feed forward/reverse Event Heads across C and D with paired releases");
#endif
}
