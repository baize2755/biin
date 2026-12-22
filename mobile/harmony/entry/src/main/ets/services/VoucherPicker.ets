import { common } from '@kit.AbilityKit';
import { camera, cameraPicker } from '@kit.CameraKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { picker, fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { image } from '@kit.ImageKit';
import { Attachment, CloudClient } from './CloudClient';
import { uploadSelectedAttachment } from './HarmonyServices';

interface Uploaded { file?: Attachment; error?: string; }

function imageExtension(uri:string):string {
  const probe=fileIo.openSync(uri,fileIo.OpenMode.READ_ONLY);
  const head=new ArrayBuffer(12);
  try {fileIo.readSync(probe.fd,head,{offset:0,length:12});}
  finally {fileIo.closeSync(probe);}
  const bytes=new Uint8Array(head);
  if(bytes[0]===255&&bytes[1]===216)return 'jpg';
  if(bytes[0]===137&&bytes[1]===80)return 'png';
  if(bytes[0]===82&&bytes[8]===87&&bytes[9]===69)return 'webp';
  return '';
}

async function imageAttachment(context: common.UIAbilityContext,client: CloudClient,uri:string): Promise<Attachment> {
  const ext=imageExtension(uri);
  const file=fileIo.openSync(uri,fileIo.OpenMode.READ_ONLY);
  const tmp=context.cacheDir+'/photo-'+util.generateRandomUUID()+'.jpg';
  try {
    const label=new fileUri.FileUri(uri).name||'报销凭证';
    if(ext){
      if(fileIo.statSync(file.fd).size>24*1024*1024)throw new Error('照片超过 24 MB');
      fileIo.copyFileSync(file.fd,tmp);
      return await client.upload(tmp,label.toLowerCase().endsWith('.'+ext)?label:label+'.'+ext,ext==='jpg'?'image/jpeg':'image/'+ext);
    }
    const source=image.createImageSource(file.fd);
    try {
      const info=await source.getImageInfo();
      const ratio=Math.min(1,2600/Math.max(info.size.width,info.size.height));
      const pixels=await source.createPixelMap({desiredSize:{width:Math.max(1,Math.round(info.size.width*ratio)),height:Math.max(1,Math.round(info.size.height*ratio))}});
      const packer=image.createImagePacker();
      try {
        const encoded=await packer.packToData(pixels,{format:'image/jpeg',quality:90});
        const out=fileIo.openSync(tmp,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY|fileIo.OpenMode.TRUNC);
        try {let n=0;while(n<encoded.byteLength){const count=fileIo.writeSync(out.fd,encoded.slice(n));if(!count)throw new Error('照片保存未完成');n+=count;}} finally {fileIo.closeSync(out);}
        return await client.upload(tmp,label+'.jpg','image/jpeg');
      } finally {await packer.release();await pixels.release();}
    } finally {await source.release();}
  } finally {fileIo.closeSync(file);try{fileIo.unlinkSync(tmp);}catch(_){}}
}

export async function pickVouchers(context:common.UIAbilityContext,client:CloudClient,capacity:number,active:()=>boolean,
  onFile:(file:Attachment,index:number,total:number)=>Promise<void>,source:string='file'):Promise<string[]> {
  if(!active()||capacity<1)return [];
  if(source==='camera'){
    const path=context.cacheDir+'/凭证-'+Date.now()+'.jpg';
    const destination=fileIo.openSync(path,fileIo.OpenMode.CREATE|fileIo.OpenMode.WRITE_ONLY);
    fileIo.closeSync(destination);
    try{
      const profile:cameraPicker.PickerProfile={cameraPosition:camera.CameraPosition.CAMERA_POSITION_BACK,saveUri:fileUri.getUriFromPath(path)};
      const shot=await cameraPicker.pick(context,[cameraPicker.PickerMediaType.PHOTO],profile);
      if(shot.resultCode===0&&active()){
        const attachment=await imageAttachment(context,client,path);
        if(active())await onFile(attachment,1,1);
      }
      return [];
    }finally {try{fileIo.unlinkSync(path);}catch(_){}}
  }
  let uris:string[]=[];
  if(source==='photos'){
    const view=new photoAccessHelper.PhotoViewPicker();
    const result=await view.select({MIMEType:photoAccessHelper.PhotoViewMIMETypes.IMAGE_TYPE,maxSelectNumber:capacity});
    uris=result.photoUris;
  }else{
    const view=new picker.DocumentViewPicker(context);
    uris=await view.select({maxSelectNumber:capacity,fileSuffixFilters:['票据和凭证|.pdf,.jpg,.jpeg,.png,.webp']});
  }
  const errors:string[]=[];
  const upload=async(uri:string):Promise<Uploaded>=>{
    try{
      if(!active())return {};
      const file=source==='file'?await uploadSelectedAttachment(context,client,uri):await imageAttachment(context,client,uri);
      return {file:file};
    }catch(error){return {error:(error as Error).message||'附件上传未完成'};}
  };
  if(!uris.length||!active())return errors;
  let pending=upload(uris[0]);
  for(let i=0;i<uris.length&&active();i++){
    const result=await pending;
    if(!active())break;
    if(i+1<uris.length)pending=upload(uris[i+1]);
    if(result.error)errors.push(result.error);
    if(result.file)await onFile(result.file,i+1,uris.length);
  }
  return errors;
}
