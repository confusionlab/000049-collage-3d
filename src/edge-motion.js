const unit=value=>Number.isFinite(value)?Math.max(0,Math.min(1,value)):0;

// MotionActivity already expresses world-space body/root speed on a 0..1
// scale. Ignore its quiet breathing floor and soften gesture/stride changes
// before expanding the exposed paper, independent of capture/render cadence.
export class EdgeMotion {
  constructor(){this.reset();}

  reset(){this.amount=0;}

  update(activityEnergy,dt) {
    if(!Number.isFinite(dt)||dt<=0)return this.amount;
    const energy=unit((unit(activityEnergy)-.08)/(.85-.08));
    const target=energy*energy*(3-2*energy);
    const timeConstant=target>this.amount?.18:.65;
    this.amount+=(target-this.amount)*(1-Math.exp(-dt/timeConstant));
    return this.amount;
  }

  extraWidth(response=0){return 6*this.amount*unit(response);}

  width(baseWidth,response=0) {
    const base=Number.isFinite(baseWidth)?Math.max(0,baseWidth):0;
    return base+this.extraWidth(response);
  }
}
