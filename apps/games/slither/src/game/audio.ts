type Tone="eat"|"boost"|"crash"|"start";
export class ArcadeAudio{
 private context?:AudioContext;private enabled=localStorage.getItem("slither_sound")!=="off";
 get isEnabled(){return this.enabled;}
 get isUnlocked(){return this.context?.state==="running";}
 async unlock(){if(!this.enabled)return;try{await this.ensure();}catch{/* Audio can be unavailable in restricted browsers. */}}
 async toggle(){this.enabled=!this.enabled;localStorage.setItem("slither_sound",this.enabled?"on":"off");if(this.enabled){await this.ensure();this.tone("start");}return this.enabled;}
 private async ensure(){if(!this.context)this.context=new AudioContext();if(this.context.state==="suspended")await this.context.resume();return this.context;}
 async play(kind:Tone){if(!this.enabled)return;try{const ctx=await this.ensure();const now=ctx.currentTime;const oscillator=ctx.createOscillator();const gain=ctx.createGain();const filter=ctx.createBiquadFilter();const settings:Record<Tone,[number,number,OscillatorType]>={eat:[680,1050,"sine"],boost:[190,110,"sawtooth"],crash:[170,42,"triangle"],start:[420,880,"square"]};const [from,to,type]=settings[kind];oscillator.type=type;oscillator.frequency.setValueAtTime(from,now);oscillator.frequency.exponentialRampToValueAtTime(to,now+(kind==="crash"?.26:.12));filter.type="lowpass";filter.frequency.value=kind==="boost"?520:2600;gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(kind==="boost"?.045:.08,now+.012);gain.gain.exponentialRampToValueAtTime(.0001,now+(kind==="crash"?.31:.17));oscillator.connect(filter);filter.connect(gain);gain.connect(ctx.destination);oscillator.start(now);oscillator.stop(now+(kind==="crash"?.33:.2));}catch{/* Ignore playback until the browser grants audio permission. */}}
 private tone(kind:Tone){void this.play(kind);}
 dispose(){void this.context?.close();this.context=undefined;}
}
