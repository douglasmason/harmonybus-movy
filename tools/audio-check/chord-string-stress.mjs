/** Reproduce native 128-frame render and UI round-trip tails without a device. */
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Processor} from '../../dev/local/processor.mjs';

const directory=process.argv[2]??fileURLToPath(new URL('../../dev/local/build/',import.meta.url));
const conditions=['quiet','surfaces-cloud','surfaces-cloud-ui'];
const aggregated=conditions.map(()=>({blocks:[],commands:[],attacks:0}));
function timing(values) {
    if(!values.length)return null;
    const sorted=values.toSorted((left,right)=>left-right);
    const percentile=fraction=>Number(sorted[Math.ceil(fraction*sorted.length)-1].toFixed(1));
    return {median:percentile(.50),p99:percentile(.99),max:percentile(1)};
}
async function measure(condition) {
    const processor=new Processor(directory);
    const output=aggregated[condition];
    let serial=0;
    const event=(track,status,address,pitch,value)=>[++serial,track,status,address,pitch,value,0,-1,0].join(',');
    const send=events=>processor.request('set','surface_events',events.join(';'));
    try {
        await processor.request('set','ch2:midi_fx1:content_map','Chord Strings');
        await processor.request('set','ch2:midi_fx1:retrigger_held','On');
        assert.equal((await processor.request('get','ch2:midi_fx1:content_map')).value,'Chord Strings');
        await send([60,64,67,71].map(pitch=>event(0,144,128+pitch,pitch,94)));
        if(condition)await processor.request('set','cmd','gexplore 3 16 127 96 71 0 127 50 64 80 64 100;play');
        for(let gesture=0;gesture<250;gesture++){
            if(condition){
                const started=performance.now();
                const on=gesture%2===0;
                const notes=Array.from({length:16},(_,index)=>event(2,on?144:128,256+index,60+index,on?95:0));
                for(const index of [0,3,7,10])notes.push(event(2,on?144:128,index,60+index,on?96:0));
                await send(notes);
                if(gesture%8===0){
                    const oldPitch=gesture%16?63:64,newPitch=gesture%16?64:63;
                    await send([event(0,128,128+oldPitch,oldPitch,0),event(0,144,128+newPitch,newPitch,91)]);
                }
                const deposits=Array.from({length:8},(_,index)=>{
                    const x=(gesture*127+index*241)%16384,y=(gesture*683+index*1751)%16384;
                    return `gcloud 3 touch14 ${96+index} ${x} ${y} ${gesture%6?98:0}`;
                });
                await processor.request('set','cmd',deposits.join(';'));
                if(condition===2){
                    await processor.request('get','ch2:midi_fx1:chord_strings_view');
                    await processor.request('snapshot');
                }
                output.commands.push((performance.now()-started)*1000);
            }
            const measured=await processor.request('step_timed',16);
            assert.equal(measured.value?.length,16,'build the current native development host');
            output.blocks.push(...measured.value.map(nanoseconds=>nanoseconds/1000));
            output.attacks+=measured.events.filter(packet=>packet[1]===146&&packet[3]>0).length;
        }
    } finally {processor.close();}
}
// Rotate order to expose warm-up and background scheduling effects.
for(let round=0;round<3;round++)for(let offset=0;offset<3;offset++)await measure((round+offset)%3);
for(const [index,data] of aggregated.entries()){
    assert.equal(data.blocks.length,12000);
    assert.equal(data.attacks,index?6000:0);
    console.log(JSON.stringify({condition:conditions[index],blocks:data.blocks.length,
        harpAttacks:data.attacks,renderUs:timing(data.blocks),
        blocksOverBudget:data.blocks.filter(time=>time>128e6/44100).length,commandGroupUs:timing(data.commands)}));
}
