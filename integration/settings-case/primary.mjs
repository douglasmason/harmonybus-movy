// Only apply the block face to interface labels, never to parameter values.
let face='Mixed';
export const primaryFont=()=>face;
export function selectPrimaryFont(value){
    if(value==='Mixed'||value==='Block')face=value;
}
export function musicalToken(token){
    const bare=token.replace(/^[\[>]+|[\]]+$/g,'');
    const roman=/^(?:sub)?[b#]?[ivIV]+(?:maj|min|sus|dim|aug|[0-9ho+#-])*(?:\/[b#]?[ivIV]+)?$/.test(bare);
    const chord=/^[A-G][#b]?(?:maj|min|dim|aug|sus|add|m|M|h|o|[0-9b#+-])*(?:\/[A-G][#b]?)?$/.test(bare);
    return roman||chord;
}
export function primaryLabel(text){
    if(face!=='Block'||!text)return text;
    return String(text).replace(/\S+/g,word=>musicalToken(word)?word:word.toUpperCase());
}
