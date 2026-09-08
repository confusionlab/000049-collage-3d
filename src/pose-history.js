import {Quaternion} from 'three';

// Animation advances independently of the held photographic frame. Keep local
// bone poses and optional actor transforms so the shutter can sample the recent
// past without rewinding mixers or advancing navigation.
export class PoseHistory {
  constructor(model,{getExtra=()=>0,setExtra=()=>{},seconds=2.5,extraObjects=[]}={}) {
    this.model=model;
    this.getExtra=getExtra;
    this.setExtra=setExtra;
    this.seconds=Number.isFinite(seconds)?Math.max(0,seconds):2.5;
    this.bones=[];
    model.traverse(object=>{if(object.isBone)this.bones.push(object);});
    this.extraObjects=[...new Set(extraObjects)].filter(object=>object?.isObject3D&&!this.bones.includes(object));
    this.objects=[...this.bones,...this.extraObjects];
    this.interpolated=new Float64Array(this.objects.length*7);
    this.reset();
  }

  reset() {
    this.time=0;
    this.samples=[];
    this.record();
  }

  record(dt=0) {
    this.time+=Number.isFinite(dt)?Math.max(0,dt):0;
    const pose=new Float64Array(this.objects.length*7);
    for(let i=0;i<this.objects.length;i++) {
      this.objects[i].position.toArray(pose,i*7);
      this.objects[i].quaternion.toArray(pose,i*7+3);
    }
    const extra=this.getExtra();
    const sample={time:this.time,pose,extra:Number.isFinite(extra)?extra:0};
    const last=this.samples.length-1;
    if(last>=0&&this.samples[last].time===this.time)this.samples[last]=sample;
    else this.samples.push(sample);

    // Preserve one sample preceding the window for interpolation at its edge.
    const cutoff=this.time-this.seconds;
    let remove=0;
    while(remove+1<this.samples.length&&this.samples[remove+1].time<cutoff)remove++;
    if(remove)this.samples.splice(0,remove);
  }

  apply(offsetSeconds=0) {
    const time=this.time+(Number.isFinite(offsetSeconds)?offsetSeconds:0);
    const first=this.samples[0],last=this.samples[this.samples.length-1];
    if(time<=first.time){this.write(first.pose,first.extra);return;}
    if(time>=last.time){this.write(last.pose,last.extra);return;}
    let low=0,high=this.samples.length-1;
    while(high-low>1) {
      const middle=(low+high)>>1;
      if(this.samples[middle].time<=time)low=middle;
      else high=middle;
    }
    const a=this.samples[low],b=this.samples[high];
    const weight=(time-a.time)/(b.time-a.time);
    for(let i=0;i<this.objects.length;i++) {
      const offset=i*7;
      for(let axis=0;axis<3;axis++) {
        this.interpolated[offset+axis]=a.pose[offset+axis]+(b.pose[offset+axis]-a.pose[offset+axis])*weight;
      }
      Quaternion.slerpFlat(this.interpolated,offset+3,a.pose,offset+3,b.pose,offset+3,weight);
    }
    this.write(this.interpolated,a.extra+(b.extra-a.extra)*weight);
  }

  restore() {
    const latest=this.samples[this.samples.length-1];
    this.write(latest.pose,latest.extra);
  }

  write(pose,extra) {
    for(let i=0;i<this.objects.length;i++) {
      this.objects[i].position.fromArray(pose,i*7);
      this.objects[i].quaternion.fromArray(pose,i*7+3);
    }
    this.setExtra(extra);
    // Actor groups may be ancestors of the model or separate scene objects.
    // Refresh ancestors as well so sampled heading reaches every bone immediately.
    for(const object of this.extraObjects)object.updateWorldMatrix(true,true);
    this.model.updateWorldMatrix(true,true);
  }
}
