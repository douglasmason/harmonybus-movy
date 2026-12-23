import {primaryLabel} from '../font/primary.mjs';
import {groupLabel, jumpLevels, panelHeading, panelSpec, normalizedMode, orderPanelGroups} from './panel-catalog.js';
import { renderBrowseView } from './browse-view.js';
import { drawHeader, drawBankBar } from './header.js';
import { fontPrint, fontWidth } from '../font/index.js';
import { appState } from '../app/state.js';

/** Navigation only: the shared controller continues to own parameters and gestures. */
export function panelNavigation(ctl:any,enabled:()=>boolean,modeName:()=>string){
    let category='Core',menu=false,choice=0,returnIndex=0,coreReturnIndex=0;
    const jump=ctl.goToPage.bind(ctl),jog=ctl.onJog.bind(ctl);
    const mode=():string=>normalizedMode(modeName());
    const group=(page:any):string=>panelSpec(mode(),page).group;
    const groups=():string[]=>orderPanelGroups([...new Set<string>((ctl.pages??[]).map(group))].filter(name=>name!=='Core'));
    let previousMode='';
    const available=():boolean=>{if(previousMode!==mode()){previousMode=mode();category='Core';menu=false;}return enabled()&&groups().length>0;};
    const indices=(name=category):number[]=>(ctl.pages??[]).flatMap((page:any,index:number)=>group(page)===name?[index]:[]).sort((a:number,b:number)=>panelSpec(mode(),ctl.pages[a]).order-panelSpec(mode(),ctl.pages[b]).order);
    const modal=():boolean=>!!(ctl.state.peek||ctl.state.pickerOpen||ctl.state.hintLines||ctl.state.menuEntered);
    function close():void {menu=false;jump(Math.max(0,Math.min(ctl.pages.length-1,returnIndex)),{remember:false});category=group(ctl.page);appState.dirty=true;}
    // Turning past the first row follows panel order. Back still uses history.
    function returnToLastCore():void {
        const core=indices('Core');
        if(!core.length)return;
        menu=false;
        category='Core';
        jump(core[core.length-1],{remember:false});
    }
    function open():void {returnIndex=ctl.pageIndex;if(category==='Core')coreReturnIndex=returnIndex;const names=groups();choice=Math.max(0,names.indexOf(category));menu=true;appState.dirty=true;}
    ctl.onJog=(delta:number,options:any={})=>{
        if(!available()||ctl.state.pickerOpen||ctl.state.menuEntered)return jog(delta,options);
        ctl.state.peek=null;ctl.state.hintLines=null;
        if(menu){if(delta<0){if(choice===0)returnToLastCore();else choice--;}else if(delta>0)choice=Math.min(groups().length-1,choice+1);appState.dirty=true;return ctl.pageIndex;}
        const pages=indices(),position=pages.indexOf(ctl.pageIndex),next=position+Math.sign(delta);
        if(next<0&&category!=='Core'){open();return ctl.pageIndex;}
        if(next>=pages.length){open();return ctl.pageIndex;}
        if(next>=0&&next<pages.length)jump(pages[next],{remember:false});
        appState.dirty=true;return ctl.pageIndex;
    };
    // A Shift-click on a long Settings row uses the same picker, jog and Back
    // as Sections. Only confirmation loads a page. The row can differ from
    // the category of the page underneath it.
    const openSections=ctl.openPicker.bind(ctl);
    const jumping=():boolean=>!!(ctl.pickerOpen&&ctl.pickerEntries[0]?.jumpLevel);
    ctl.openPicker=()=>{
        if(!menu||!available())return openSections();
        const name=groups()[choice],levels=jumpLevels(mode(),name);
        if(!levels)return openSections();
        const pages=indices(name);
        const entries=levels.flatMap(level=>{
            const index=pages.find(candidate=>ctl.pages[candidate].level===level);
            if(index===undefined)return [];
            const page=ctl.pages[index];
            return [{name:panelHeading(mode(),page,page.name),index,jumpLevel:level}];
        });
        if(!entries.length)return openSections();
        ctl.state.pickerEntries=entries;
        ctl.state.pickerIndex=0;
        ctl.state.pickerOpen=true;
        appState.dirty=true;
        return true;
    };
    ctl.goToPage=(index:number,options:any={})=>{
        // Track changes and layout rebuilds restore the row, never an old jump.
        if(jumping())ctl.closePicker();
        available();
        const result=jump(index,options);category=group(ctl.page);menu=false;return result;
    };
    // The shared picker jumps internally, bypassing the public goToPage wrapper.
    const selectSection=ctl.pickerSelect.bind(ctl);
    ctl.pickerSelect=()=>{
        if(jumping()){
            const entry=ctl.pickerEntries[ctl.pickerIndex];
            ctl.closePicker();
            appState.dirty=true;
            const page=ctl.pages[entry.index];
            if(!menu||page?.level!==entry.jumpLevel||group(page)!==groups()[choice])return false;
            ctl.goToPage(entry.index,{remember:false});
            return true;
        }
        const selected=selectSection();
        if(selected && available()){category=group(ctl.page);menu=false;}
        return selected;
    };
    const navigation={
        restore(state:any):void {
            returnIndex=Number.isInteger(state?.returnIndex)?state.returnIndex:ctl.pageIndex;
            coreReturnIndex=Number.isInteger(state?.coreReturnIndex)?state.coreReturnIndex:0;
            const names=groups();
            if(state&&names.includes(state.category)){
                category=state.category;menu=!!state.menu;choice=names.indexOf(category);
            }else if(state?.menu){
                category='Core';menu=true;choice=Math.max(0,Math.min(names.length-1,state.choice??0));
            }
            // The cursor may have moved away from the active group before a track switch.
            if(state?.menu){
                const highlighted=names.indexOf(state.groups?.[state.choice]);
                if(highlighted>=0)choice=highlighted;
            }
        },
        canMove(direction:number):boolean {
            const bound=(index:number,count:number)=>direction<0?index>0:index<count-1;
            if(ctl.state.pickerOpen)return bound(ctl.state.pickerIndex,ctl.state.pickerEntries.length);
            if(ctl.state.menuEntered&&ctl.page?.entries)return bound(ctl.menuIndex(),ctl.page.entries.length);
            if(!available())return bound(ctl.pageIndex,ctl.pages.length);
            if(menu)return direction<0?choice>0||indices('Core').length>0:choice<groups().length-1;
            const pages=indices(),position=pages.indexOf(ctl.pageIndex);
            return direction>0||position>0||category!=='Core';
        },
        active:available,
        isMenu:()=>available()&&menu,
        click():boolean {if(!available()||modal())return false;if(menu){category=groups()[choice]??'Core';menu=false;const first=indices()[0];if(first!==undefined)jump(first,{remember:false});}else open();appState.dirty=true;return true;},
        back():boolean {
            if(jumping()){appState.dirty=true;return ctl.closePicker();}
            if(!available()||modal())return false;
            if(menu){
                if(category!=='Core'){
                    menu=false;
                    const target=ctl.pages[coreReturnIndex];
                    jump(target&&group(target)==='Core'?coreReturnIndex:0,{remember:false});
                    category='Core';
                }else close();
            }else if(category!=='Core')open();
            else return false;
            appState.dirty=true;return true;
        },
        renderMenu():boolean {
            if(!menu||!available())return false;
            const currentMode=mode(),names=groups(),highlight=names[choice];
            if(ctl.pickerOpen){
                if(!jumping())return false;
                const rows=ctl.pickerEntries.map((entry:{name:string})=>({name:primaryLabel(entry.name)}));
                renderBrowseView(rows,ctl.pickerIndex,primaryLabel(groupLabel(highlight,currentMode)+' > Jump to'),primaryLabel('Back:cancel Click:go'));
                return true;
            }
            const rows=names.map(name=>({name:(name===category?'* ':'  ')+primaryLabel(groupLabel(name,currentMode))}));
            const hint=jumpLevels(currentMode,highlight)?'Click:enter Shift+click:jump':'Left:back Click:enter';
            renderBrowseView(rows,choice,primaryLabel(currentMode+' > Settings'),primaryLabel(hint));
            return true;
        },
        renderTrail():void {
            if(!available()||menu)return;
            const pages=indices(),position=Math.max(0,pages.indexOf(ctl.pageIndex));
            // Touch overlays keep category-scoped chrome; never expose all HB pages.
            // Solid group segments occupy y=7; the selection also occupies y=8.
            // Shared widgets begin at y=9 and have already replaced the outer bar.
            fill_rect(0,7,128,2,0);drawBankBar(position,pages.length,false,undefined,true);
            if(modal()||ctl.state.touched>=0)return;
            fill_rect(0,0,128,7,0);drawHeader(primaryLabel(panelHeading(mode(),ctl.page,ctl.pageLabel())),(position+1)+'/'+pages.length);
            const label=primaryLabel(groupLabel(category,mode()));
            const trail=primaryLabel(mode())+' > '+label;
            fill_rect(0,57,128,7,0);
            fontPrint(1,58,fontWidth(trail)<=126?trail:label,1);
        },
        location:()=>({category,menu,choice}),
        state:()=>({mode:mode(),category,menu,choice,returnIndex,coreReturnIndex,groups:groups(),indices:indices()})
    };
    ctl.hbNavigation=navigation;
    return navigation;
}
