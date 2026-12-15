(function () {
  const STORAGE_KEY = 'our_love_border_collie_v1';
  const MAX_MEAL_JIN = 1.0;                   // 单轮消化最多吃 1.0 斤
  const DIGEST_DURATION_MS = 4 * 3600 * 1000; // 消化时长 4 小时
  const SLEEP_START_HOUR = 23;                // 晚上 23:00 睡觉
  const WAKE_UP_HOUR = 8;                     // 早上 08:00 起床

  const DEFAULT_STATE = {
    name: '小鸡毛',
    weight: 9.2,          // 体重 kg（范围 4.5 ~ 24.0）
    fullness: 75,         // 饱腹度 0 ~ 100
    feedCount: 0,
    petCount: 0,
    digestingJin: 0,      // 当前胃里正在消化的食物（斤）
    digestStartTime: null,
    digestEndTime: null,
    lastFedAt: null,      // 上次成功投喂，首用从首次打开开始
    chargedDays: 0,       // 这个投喂周期已扣过的整天数
    fullnessAt: null,     // 饱腹度有独立的时间基准
    lastVisit: Date.now()
  };

  let sleepTestToggle = false;
  let isDragging = false;

  function round1(num) {
    return Math.round(num * 10) / 10;
  }

  function round2(num) {
    return Math.round(num * 100) / 100;
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const parsed = JSON.parse(raw);
      // 自动把旧版默认名字「奥利奥」切换成「小鸡毛」
      if (parsed.name === '奥利奥') parsed.name = '小鸡毛';
      const count=Number(parsed.petCount);
      return { ...DEFAULT_STATE, ...parsed, petCount:Number.isSafeInteger(count)&&count>=0?count:0 };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }

  function isRealSleepHour(date = new Date()) {
    const h = date.getHours();
    return h >= SLEEP_START_HOUR || h < WAKE_UP_HOUR;
  }

  function isSleeping() {
    const realSleep = isRealSleepHour();
    return sleepTestToggle ? !realSleep : realSleep;
  }

  function formatCountdown(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  // 每满 24 小时结算一次。摸头、登录、刷新和睡眠都不改变最近一次投喂时间。
  const DAY_MS = 24 * 3600000;
  const LOSS_PER_DAY = 0.2;
  const MIN_KG = 4.5;
  const FULLNESS_STEP = 15 * 60000;

  function syncStateWithClock(state, now = Date.now()) {
    // 旧存档只有正在消化的食物能提供确切的投喂时间。
    if (!Number.isFinite(state.lastFedAt)) {
      state.lastFedAt = state.digestingJin > 0 && Number.isFinite(state.digestStartTime)
        ? state.digestStartTime : now;
      state.chargedDays = 0;
    }
    if (!Number.isSafeInteger(state.chargedDays) || state.chargedDays < 0) state.chargedDays = 0;
    if (!Number.isFinite(state.fullnessAt)) {
      state.fullnessAt = Number.isFinite(state.lastVisit) ? state.lastVisit : now;
    }
    let justDigested = null;
    // 一次离线可能跨过消化和减重两个时间点，先结算第 4 小时的增重。
    if (state.digestingJin > 0 && Number.isFinite(state.digestEndTime) && now >= state.digestEndTime) {
      const eatenJin = state.digestingJin;
      const prevWeight = state.weight;
      state.weight = Math.min(24, round2(prevWeight + eatenJin * 0.5));
      justDigested = { eatenJin, actualGain: round2(state.weight - prevWeight) };
      state.fullnessAt = state.digestEndTime;
      state.digestingJin = 0;
      state.digestStartTime = null;
      state.digestEndTime = null;
    }
    if (!state.digestingJin) {
      const steps = Math.floor((now - state.fullnessAt) / FULLNESS_STEP);
      if (steps > 0) {
        state.fullness = Math.max(0, round1(state.fullness - 0.5 * steps));
        state.fullnessAt += steps * FULLNESS_STEP;
      }
    }
    const days = Math.floor((now - state.lastFedAt) / DAY_MS);
    if (days > state.chargedDays) {
      const loss = (days - state.chargedDays) * LOSS_PER_DAY;
      state.weight = Math.max(MIN_KG, round2(state.weight - loss));
      state.chargedDays = days;
    }
    saveState(state);
    return justDigested;
  }

  function formatKg(weight) {
    return weight.toFixed(2).replace(/0$/, '');
  }

  const isFull = state => state.fullness >= 100;
  const bellyLevel = state => ease((state.fullness-82)/18);

  function getBodyStatus(state) {
    if (isSleeping()) {
      return { label: '呼呼大睡', color: '#838bb0', isHungry: false };
    }
    if (isFull(state)) return { label: '吃饱啦', color: '#ce7c4c', isHungry: false };
    if (state.weight <= MIN_KG && !state.digestingJin) {
      return { label: '瘦成皮包骨', color: '#bd7050', isHungry: true };
    }
    if (state.fullness < 20) {
      return { label: '肚子饿啦', color: '#c4837a', isHungry: true };
    }
    if (state.weight < 6) {
      return { label: '瘦巴巴', color: '#bd805e', isHungry: false };
    }
    if (state.weight < 8.0) {
      return { label: '轻盈小鸡毛', color: '#cf9872', isHungry: false };
    }
    if (state.weight < 12.0) {
      return { label: '元气小鸡毛', color: '#7ea68a', isHungry: false };
    }
    if (state.weight < 16.0) {
      return { label: '软乎乎小胖', color: '#e09b5e', isHungry: false };
    }
    if (state.weight < 20.0) {
      return { label: '圆滚滚面包', color: '#d67e63', isHungry: false };
    }
    return { label: '糯米团子', color: '#c96565', isHungry: false };
  }

  function bodyAmount(weight) {
    const delta=Math.max(4.5,Math.min(24,weight))-9.2;
    const p=delta<0?delta/4.7:delta/14.8;
    // Make the first few meals visible without jumping at the default weight.
    return p*(1+(delta<0?.24:.88)*(1-Math.abs(p)));
  }

  // Same seven curves, with corresponding hip, heel and toe landmarks.
  // Moving the paws and feet with the ribs keeps the outline soft at both limits.
  function hipOffset(a,thin) {return a*(a>0?3.5:3.15)-4.15*thin;}
  const bodyCurves=[
    [32.65,68.55,32.48,72.36,32.15,76.72,
     32.64,78.65,34.28,79.25,35.76,77.83,
     36.51,77.04,37.1,76.67,38.1,76.48,
     41.84,75.55,50.23,75.46,54.0,76.42,
     55.0,76.6,55.58,77.03,56.26,77.89,
     57.56,79.27,59.21,78.81,59.32,76.81,
     59.32,73.45,59.58,69.07,60.12,65.52],
    [29.01,68.44,29.3,72.12,29.88,76.9,
     30,78.69,31.79,79.55,33.3,78.13,
     34.18,77.27,34.78,77.09,36.22,76.94,
     41.84,76.12,48.94,75.82,55.29,76.7,
     56.34,76.76,56.73,77.08,57.15,77.73,
     58.09,79.13,60.52,78.91,60.95,77.25,
     61.23,73.01,62.51,68.2,63.27,65.52],
    [24.96,69.64,25.47,73.77,28.23,76.04,
     28.58,79.06,31.12,79.84,32.89,78.07,
     33.69,77.55,34.16,77.30,35.26,77.45,
     41.76,78.05,50.66,78.06,56.74,77.45,
     57.81,77.27,58.47,77.57,59.30,78.16,
     61.19,79.74,63.47,79.09,63.93,76.29,
     66.98,73.76,67.46,69.73,66.77,65.52]
  ];
  // Narrow the waist progressively over the last 1.5 kg.
  const leanBody=[36.87,68.6,39.56,69.69,37.1,76.66,
    36.84,78.84,38.71,79.2,39.72,77.66,
    40.4,76.63,40.8,76.09,41.38,75.78,
    43.22,74.86,48.5,74.77,50.66,75.7,
    51.62,76.02,51.98,76.93,52.62,77.74,
    53.67,79.34,55.5,78.98,55.06,76.55,
    52.86,70.14,55.3,68.3,55.97,65.52];
  function frontBody(amount,thin,puff=0) {
    const limit=bodyCurves[amount<0?0:2];
    const v=bodyCurves[1].map((n,j)=>Math.round((n+(limit[j]-n)*Math.abs(amount))*100)/100);
    if(thin) for(let i=0;i<v.length;i++)v[i]+=(leanBody[i]-bodyCurves[0][i])*thin;
    // Round only the belly, keeping collar, paw joints and soles anchored.
    if(puff>0){
      const widen=puff*(1-.47*Math.max(0,amount)+.27*thin);
      v[0]-=5.48*widen; v[2]-=5.1*widen; v[4]-=1.30*widen;
      v[6]-=1.04*widen; v[8]-=.35*widen;
      v[30]+=.38*widen; v[32]+=1.04*widen; v[34]+=1.32*widen;
      v[36]+=4.94*widen; v[38]+=5.48*widen; v[40]+=puff*(2.82+thin*1.75-1.23*Math.max(0,amount));
      const drop=puff*(1-.57*Math.max(0,amount)+.36*thin);
      for(const [n,k] of [[13,.33],[15,.78],[17,1.29],[19,3.55],[21,3.55],[23,1.28],[25,.84],[27,.47]]) v[n]+=drop*k;
    }
    let d='';
    for(let i=0;i<v.length;i+=6)d+='C'+v.slice(i,i+6).join(' ');
    return d;
  }
  // A single contour from the collar, around both ears, and back to the collar.
  // Each group of six coordinates is a cubic curve. The ear-fold lines share
  // their anchors with that contour. The muzzle keeps its own proportions.
  const headCurves=[
    [35.4,57.7, 33.45,55.73,32.65,52.36,33.50,47.67,
     31.29,47.77,29.7,45.78,30.65,42.68,
     31.8,39.28,35.41,35.8,39.57,37.85,
     43.45,35.24,49.1,35.24,53.1,37.96,
     56.43,35.98,60.41,38.14,62.14,42.1,
     64.07,46.52,61.6,49.13,58.89,49.14,
     59.31,52.75,58.12,56,56.33,57.89],
    [32.2,57.7, 29.55,56.1,28.85,52.02,30.78,47.58,
     28.63,47.54,27.05,45.54,28.23,42.5,
     29.57,39.2,33.28,35.7,38.38,37.78,
     42.83,34.89,49.33,34.88,54.31,37.92,
     57.95,35.38,62.36,37.95,64.55,41.87,
     66.82,46.22,64.12,49.07,61.63,49.11,
     62.48,52.76,61.82,55.83,59.53,57.89],
    [29.46,57.7, 24.25,55.74,23.93,51.32,27.47,46.65,
     25.3,46.7,23.8,44.27,25.31,41.31,
     27.12,37.62,31.66,35.32,36.3,37.43,
     41.57,34.12,50.71,34.25,56.55,37.68,
     60.42,35.16,65.85,37.52,67.53,41.52,
     69.43,46.06,66.57,48.36,64.83,48.25,
     67.67,52.56,66.39,55.93,62.27,57.89]
  ];
  function faceShape(amount,thin) {
    const target=headCurves[amount<0?0:2];
    const v=headCurves[1].map((n,i)=>n+(target[i]-n)*Math.abs(amount));
    // Only at very low weights do the lower cheeks taper inward.
    v[0]+=thin*1.48;v[2]+=thin*2.94;v[4]+=thin*2.4;
    v[38]-=thin*2.38;v[40]-=thin*2.85;v[42]-=thin*1.48;
    const xy=i=>v[i]+' '+v[i+1];
    const folds='M'+xy(18)+'q-.96.6-1.64 1.53 M'+xy(24)+'l.85 1.12 M'+xy(6)+'q1.1-2.55 2.5-3.95 M'+xy(36)+'q-2.24-2.63-3.29-5.43';
    const l=v[0]+.52,r=v[42]-.35;
    const collar='M'+l+' 57.86C'+(l+(r-l)*.25132)+' '+(60.31+.96*amount)+' '+(l+(r-l)*.76266)+' '+(61.1+.96*amount)+' '+r+' 58.06';
    return {v,folds,collar,side:32.2-v[0]};
  }
  function cheekLine(head,earL=0,earR=0,tuck=0) {
    const v=head.v.slice();
    v[2]-=tuck*1.8;v[4]-=tuck*2.2;
    v[38]+=tuck*2.2;v[40]+=tuck*1.8;
    v[11]-=earL;v[13]-=earL;v[15]-=earL;v[17]-=earL*.56;
    v[27]-=earR*.6;v[29]-=earR;v[31]-=earR;v[33]-=earR;
    return 'M'+v[0]+' '+v[1]+'C'+v.slice(2).map(n=>Math.round(n*1000)/1000).join(' ');
  }

  const strideSeconds = .44;

  // These overlapping arcs have independent start and release times, so a paw
  // can arrive at the cheek while the body is still settling into the stroke.
  function arc(t,start,end) {
    if(t<=start || t>=end)return 0;
    const s=Math.sin(Math.PI*(t-start)/(end-start));
    return s*s;
  }
  const petReactions = [
    {
      name:'歪头蹭手',speech:'这边也要蹭一下～',ms:1840,paws:['cheek','hello'],
      motion(t,p) {
        const first=arc(t,0,.65), rub=arc(t,.40,1);
        p.roll=-6*arc(t,0,.78)-3*arc(t,.48,1);
        p.head=-13*first-10*rub;
        p.nodY=1.1*first-.2*rub;
        p.left=.78*arc(t,.04,.85)+.38*rub;
        p.right=.5*arc(t,.13,.95);
        p.sweepL=.6*first-.65*rub;
        p.eyes=.96*arc(t,.015,.8)+.65*rub;
        p.face=-1.25*arc(t,.1,.9);
      }
    },{
      name:'举爪击掌',speech:'给你一只爪，啪！',ms:1510,paws:['hello','highFive'],
      motion(t,p) {
        const wind=arc(t,0,.36),reach=arc(t,.11,.96);
        p.squash=.055*wind-.03*reach;
        p.roll=4*wind-7*arc(t,.08,.91);
        p.head=6*arc(t,.03,.39)-8*arc(t,.18,1);
        p.left=.51*arc(t,.1,.89);p.right=reach;
        p.sweepR=2.9*arc(t,.20,.58)-2.2*arc(t,.54,.95);
        p.lift=1.9*arc(t,.19,.88);
        p.mouth=.68*arc(t,.16,.63);p.eyes=.85*arc(t,.4,.97);
      }
    },{
      name:'双爪捧脸',speech:'脸颊也想被摸摸～',ms:2060,paws:['peek','peek'],
      motion(t,p) {
        p.left=.93*arc(t,.02,.85);p.right=.93*arc(t,.08,.98);
        p.sweepL=-1.7*arc(t,.15,.65);p.sweepR=.95*arc(t,.4,.92);
        p.head=5*arc(t,.04,.55)-10*arc(t,.43,1);
        p.roll=3*arc(t,0,.59)-4*arc(t,.50,1);
        p.squash=.065*arc(t,0,.77);
        p.nodY=1.5*arc(t,.06,.64);
        p.eyes=arc(t,.06,.66);p.face=-1.5*arc(t,.44,1);
      }
    },{
      name:'开心连跳',speech:'被摸得好开心，再跳一下！',ms:1570,paws:['highFive','highFive'],
      motion(t,p) {
        const first=arc(t,.12,.52),second=arc(t,.53,.90);
        p.lift=8.3*first+5.5*second;
        p.squash=.105*arc(t,0,.22)-.048*first+.10*arc(t,.435,.64)-.033*second+.055*arc(t,.83,1);
        p.left=.89*arc(t,.09,.58)+.67*arc(t,.55,.95);
        p.right=.86*arc(t,.12,.61)+.68*arc(t,.57,.97);
        p.head=-6*arc(t,.17,.57)+5*arc(t,.60,.96);
        p.nodY=1.3*arc(t,.04,.23)+1.1*arc(t,.46,.64);
        p.mouth=.85*first+.65*second;p.eyes=.78*arc(t,.41,.65)+.7*arc(t,.80,1);
      }
    },{
      name:'摇尾扭扭',speech:'尾巴一摇，身子也跟着扭起来啦。',ms:1730,paws:['wave','wave'],
      motion(t,p) {
        const e=arc(t,0,1),a=t*Math.PI*3.8;
        p.roll=-10*e*Math.sin(a);p.head=8*e*Math.sin(a-.67);
        p.left=e*(.58+.40*Math.sin(a-.35));p.right=e*(.58-.40*Math.sin(a-.35));
        p.sweepL=2.2*e*Math.cos(a);p.sweepR=-p.sweepL;
        p.nodY=.85*e*Math.cos(a*2);p.face=e*Math.sin(a-.92);
        p.eyes=.95*arc(t,.02,.96);p.squash=.025*e*Math.cos(a*2);
      }
    },{
      name:'抱抱你',speech:'小爪爪给你，抱一下！',ms:1820,paws:['kiss','kiss'],
      motion(t,p) {
        const gather=arc(t,.015,.85),release=arc(t,.45,.98);
        p.left=Math.pow(gather,.78);p.right=Math.pow(arc(t,.065,.87),.78);
        p.sweepL=-1.1*release;p.sweepR=-1.1*arc(t,.49,1);
        p.squash=.048*arc(t,0,.68)-.038*release;
        p.head=4*arc(t,.05,.53)-8*arc(t,.36,.97);
        p.nodY=.9*gather-1.2*release;p.lift=2.1*release;
        p.eyes=.98*arc(t,.05,.92);
      }
    }
  ];
  const touchChannels=['head','nodY','roll','left','right','lift','squash','eyes','face','mouth','sweepL','sweepR'];
  function touchPose(reaction,t) {
    const pose=Object.fromEntries(touchChannels.map(ch=>[ch,0]));
    reaction.motion(t,pose);
    pose.eyes=Math.min(1,pose.eyes);
    return pose;
  }

  const rubReaction={name:'顺着手蹭蹭',paws:['cheek','cheek']};

  function rubPose(hand,age) {
    const w=hand.strength;
    const breath=Math.sin(age*4.35);
    const side=hand.x, body=hand.trail;
    const crown=Math.max(0,-hand.y);
    const cheek=Math.min(1,Math.abs(side)*1.4);
    // A small upward nudge continues into a pause, with the forepaws trailing the turn.
    const nudge=hand.rest*(.72+.28*Math.cos(age*4.5));
    const snuggle=(.18+.12*crown+.13*nudge)*Math.sin(hand.phase);
    const tilt=side*.88+snuggle;
    const paw=body*.58+side*.42;
    const earLift=w*(.45+hand.energy*1.55+crown*.75);
    return {
      roll:w*(4.3*body+.6*breath),
      head:w*(10*tilt+1.2*nudge*side),
      nodY:w*(.85*hand.y+.65*Math.cos(hand.phase)-.62*nudge),
      left:w*(.57-.28*paw+.045*breath+.04*crown),
      right:w*(.57+.28*paw-.045*breath+.04*crown),
      sweepL:w*(.62-.92*paw),sweepR:w*(.62+.92*paw),
      eyes:Math.min(1,w*1.18),face:w*(1.45*side+.48*snuggle),
      squash:w*(.012+.018*breath+.022*crown-.012*nudge),
      mouth:0,lift:0,
      tail:w*(17+18*hand.energy)*Math.sin(hand.wag),
      blush:w*(.44+.17*cheek+.12*nudge),
      earL:earLift*(.54-.46*side)*Math.sin(hand.wag-.4),
      earR:earLift*(.54+.46*side)*Math.sin(hand.wag+.35)
    };
  }

  const bound = (v, a, b) => Math.max(a, Math.min(b, v));
  const unit = v => bound(v, 0, 1);
  const ease = t => { const n = unit(t); return n*n*(3-2*n); };
  const blend = (a, b, t) => a + (b-a)*t;
  const createPetPainter = (() => {
  const rnd = (a, b) => blend(a, b, Math.random());
  const num = v => Math.round(v*100)/100;
  const pairs = s => s.trim().split(/\s+/).map(p => p.split(',').map(Number));
  const tau = Math.PI*2;
  const point = p => num(p[0])+' '+num(p[1]);

  // Each silhouette follows the same landmarks, so the lines stay attached between drawings.
  // The top of the head runs from the left cheek, around both ears, to the right cheek.
  const heads = {
    front: ['35,48 32.6,45 32.4,41.4 33.4,38 31.4,38.1 29.1,36.3 29.7,32.3 33.6,28.4 40.3,27.9 51,25.6 61,27.8 65.3,27.1 70,29.6 72.7,33.8 72.6,37.4 70.4,39.2 68.2,39 68.7,43.6 66.1,47.8', [50.35,37.4,0], [37,30.1,38.8,28.8], [62.4,29.2,63.3,30.4], [66.7,36.1,65.6,33.7], 4.6],
    down: ['33.4,47.6 29.6,45.2 28.8,40.2 31.4,35.7 33.5,32.6 32.8,30.2 35,26.9 39.8,24.3 45.4,25.8 52.4,24.7 58.1,25.8 62.3,25 68.8,24.3 73.1,26.4 74.7,30.3 72.8,34.5 66.4,36.3 67,39.5 66.1,43.5', [45.7,38.5,-4.2], [37,28,41,25.7], [59.6,26.6,60.8,27.6], [65.6,33.7,64.4,31.5], 4.7],
    flying: ['32.1,46.7 28.7,44.5 27.6,39 30.4,34.1 33.7,30.5 35.4,25.4 39.3,20.6 45.6,19.2 48.2,23.2 53.3,23.6 57.6,24.8 64.9,20.6 71.4,18.2 75.7,21.5 75.8,26.4 71.2,31.2 65.3,33.4 66.55,37.2 66.6,41.7', [44.2,37.6,-6.1], [38.5,25.5,43.4,23.6], [59,25.5,60.35,26.2], [64.3,31.8,62.9,30.1], 4.7],
    flick: ['32.5,46.2 29,43.9 28.5,38.4 30.6,34.2 34.1,30 35.6,24.5 39.5,19.7 43.9,18.1 47.5,22.7 53.6,23.1 58.4,24.1 63.7,18.7 69.3,15.8 74.5,18.1 75.4,22.2 71.2,28.7 65.7,32.4 67.0,37.2 66.4,42.1', [45.1,37.2,-5.3], [38.5,25.3,43.2,23.1], [59.7,24.8,60.7,25.6], [64.1,30.7,63,28.9], 4.55]
  };
  // Short forepaws swing from the collar, well above both running feet.
  const hands = {
    rest:['68.8,47.9 72.3,47 75,48.6 74.1,51.8 68.4,55.3','35,54.8 31.4,53.1 28.2,50 28.7,47.5 32.1,47'],
    gather:['67.4,46.1 70.7,45.8 73.1,47.7 72.2,50.1 67,53.7','35.5,54.3 31.8,54 29.6,51.6 30.4,49.2 32,47.8'],
    split:['70.1,42.2 73.3,43.8 73.8,46 71.7,47.9 68.4,49.9','34.75,54.4 31.7,54.8 28.5,54.2 27.85,51.7 29.1,49.4'],
    drive:['69.5,43.4 73.9,44.6 75,46.7 73.1,49.4 68.2,51.3','35.2,54.8 31.1,52.7 27.4,49.8 27.5,47.4 30.1,46.2'],
    swing:['68.3,44.35 71.5,46.7 71.55,49.4 69.6,51.8 65.9,53.3','35.1,52.4 30.3,50.25 26.65,47.2 26.3,44.55 29.35,44.1'],
    brake:['67.4,46.6 72.9,47.9 75.1,50.5 74,53 68.3,53.7','35.8,52.9 31.2,51.4 26.3,47.2 26.6,44.7 30.3,44.5'],
    waveUp:['69.4,46.8 74.2,41.9 78.1,40.75 79.55,43.15 69.2,54.4','34,55.4 31,54.2 29,52.5 29.3,50 32.8,49'],
    waveIn:['68.7,46.9 71,41.7 74.1,39 76.7,40.45 69.65,54.7','34.9,55.3 32,54.9 30.1,52.6 30.2,50.3 32.8,49.3'],
    wide:['70.4,46.8 76.3,44.6 79.2,45.6 78.7,48.4 69,53.5','34.4,53.3 29.1,51.6 24.7,47.8 25.2,45.2 30.1,45.8'],
    tuck:['68.2,47.5 71.5,46.3 73,48.2 71.8,51.5 67.8,54.1','35.2,54.7 31.1,53.5 28.7,51.1 29.65,48.6 32.6,48.2']
  };
  // Two continuous, rounded feet. On the split leap one sole turns toward the viewer.
  const legs = {
    stand:'68,57.1 67.7,62.2 67.3,67.3 66.4,70.3 63.7,70.6 60.8,68.8 48,68.2 40.9,68.7 38.35,70.55 35.8,70.4 35,66.2 35,58',
    crouch:'68.2,56.4 68.3,62.3 70,66.9 69.5,69.6 65.9,70.3 61.3,68.8 52.3,68.3 45.6,69.4 41.4,70.8 37.6,70.2 35.6,65.6 35.4,58.3',
    plantA:'68,54.8 68,59.3 66.1,63.4 60.3,65.7 53.7,66.4 48.7,66.9 43.6,70.5 39.7,71.1 37.6,69.5 39.0,66.5 36.6,62.6 35.5,56.4',
    loadA:'68,54.8 68,59.3 66.4,63.0 62.8,65.0 58.1,66 54.3,67.0 52.4,70.5 48.9,71.1 46.4,70.2 45.3,67.3 38.3,63.9 35.5,56.4',
    pushA:'68,54.8 68,59.3 67.2,62.4 65.9,64.2 65.4,66.3 64.2,68.9 62.6,70.7 60,71.1 57.7,69.9 55.9,67.0 40.3,64.1 35.5,56.4',
    liftA:'68,54.8 68,59.3 68.8,60.7 70.4,60.8 72.1,60.0 73.4,60.7 73.6,62.2 71.1,64.8 67.0,65.9 61.3,66.1 40.4,64.0 35.5,56.4',
    tuckA:'68,54.8 68,58.7 68.9,59.8 70.3,59.9 71.4,60.4 71.8,61.4 71.2,62.8 69.5,64.0 65.6,64.8 60.0,66.0 40.4,64.0 35.5,56.4',
    passB:'68,54.8 68,59.3 67.4,62 65.4,64 62.7,65.1 59.5,65.6 57.1,66.7 54.3,67.0 51.7,66.8 48.0,66 40.0,63.9 35.5,56.4',
    swingB:'68,54.8 68,59.3 66.2,63.0 61.5,65.1 54.8,66.2 46.6,66.3 40.4,67.8 36.6,68.0 34.4,66.3 35.7,63.5 36.5,60.9 35.5,56.4',
    reachA:'68,54.8 68,59.3 66,63.1 60.6,65.3 53,66.0 47.2,66.5 41.8,69.7 37.4,70.0 34.9,68.2 35.6,65.3 36.4,62.0 35.5,56.4',
    skid:'68.8,57.4 69.6,62.3 71.5,65.6 71.8,68.7 68.4,70.1 64,69 54.7,68.6 47.65,69.35 42.3,70.9 37.4,70.8 36.1,68.7 37.1,61.6',
    knees:'67.3,56 67.4,61 69.1,64.2 70.4,65.4 69.6,67.3 65.7,68 55,66.4 47.9,66.8 44.8,68.8 42.3,68.2 40.2,65.4 36.5,57.3',
    kick:'67.7,55.2 68.1,58.8 72.9,57.5 75.2,58.5 74.5,61.8 68.1,66 51.4,67.8 43.3,68.6 39.8,70.7 36.5,70.4 35.5,66.3 35,57.6'
  };
  // The far leg traces the other half of each stride. One toe stays in contact at touchdown.
  // Each pair is the centre of the far toe, beneath the closed outline of the near leg.
  const farToes = {
    plantA:[67.9,61.1], loadA:[63.2,63.1], pushA:[43.6,65], liftA:[36.5,66.65],
    tuckA:[39.7,68.2], passB:[49.2,68.1], swingB:[61.7,68.3], reachA:[70,62.5]
  };
  for (const a of Object.values(heads)) a[0] = pairs(a[0]);
  for (const a of Object.values(hands)) { a[0]=pairs(a[0]); a[1]=pairs(a[1]); }
  for (const k of Object.keys(legs)) legs[k]=pairs(legs[k]);

  function drawing(h, ar, le, options={}) {
    const head = heads[h], arm=hands[ar], leg=legs[le];
    const {dx=0,dy=0,tilt=0,rise=0,sx=1,sy=1,tail=1,tailY=0,happy=0,blush=0,gaze=0}=options;
    const rad=tilt*Math.PI/180, cos=Math.cos(rad), sin=Math.sin(rad);
    const at = (a,b) => [51+dx+(a-51)*cos-(b-45)*sin, 45+dy+(a-51)*sin+(b-45)*cos];
    const headPoints=head[0].map(p => at(...p));
    const armRight=arm[0].map(([a,b],i)=>[a+dx*(5-i)/9,b+dy*(5-i)/8]);
    const armLeft=arm[1].map(([a,b],i)=>[a+dx*(i+1)/9,b+dy*(i+1)/8]);
    const ring=[...headPoints,...armRight,...leg,...armLeft];
    const face=head[1];
    const far=head[2], top=head[3], near=head[4];
    const left=head[0][0],right=head[0][18],depth=head[5];
    const line = [
      headPoints[4],at(far[0],far[1]),at(far[2],far[3]),headPoints[8],
      headPoints[10],at(top[0],top[1]),at(top[2],top[3]),
      headPoints[16],at(near[0],near[1]),at(near[2],near[3]),
      at(left[0]+.9,left[1]+.35),at(left[0]+8,left[1]+depth),at(right[0]-12,right[1]+depth+1.7),at(right[0]-.75,right[1]+.75)
    ];
    const tx=leg[1][0]-1.3,ty=leg[1][1]-1.3;
    const tailPoints=[[tx-2,ty-1],[tx+2.3,ty-1],[tx+3+tail*3.8,ty-1.2+tailY],[tx+4+tail*4.1,ty+.4+tailY],
      [tx+2+tail*2.8,ty+2.4+tailY*.7],[tx-2,ty+2.9]];
    const fc=at(face[0]+gaze,face[1]);
    return [...ring.flat(),...line.flat(),...tailPoints.flat(),fc[0],fc[1],face[2]+tilt,rise,sx,sy,happy,blush,...(farToes[le] || [52,61])];
  }
  const D = {
    idle:drawing('front','rest','stand',{tail:.35}),
    peek:drawing('front','gather','stand',{tilt:-5.5,dx:-.9,dy:-.25,gaze:-1.25,tail:.48,tailY:-1}),
    preload:drawing('down','gather','crouch',{dx:-.4,dy:1.55,sx:1.045,sy:.915,tail:.52,tailY:1.3}),
    contactA:drawing('down','split','plantA',{dx:-.45,dy:-.35,tail:.68}),
    squashA:drawing('down','drive','loadA',{dx:-.6,dy:.5,sx:1.015,sy:.972,tail:.65,tailY:.65}),
    pushA:drawing('flying','swing','pushA',{dx:-.55,dy:.4,sy:1.008,tail:.88,tailY:-.55}),
    flyA:drawing('flying','swing','liftA',{dx:-.35,rise:3.5,tail:.90,tailY:-1.0}),
    contactB:drawing('down','swing','tuckA',{dx:-.4,dy:-.35,tail:.67}),
    squashB:drawing('down','drive','passB',{dx:-.55,dy:.5,sx:1.015,sy:.972,tail:.65,tailY:.65}),
    pushB:drawing('flying','split','swingB',{dx:-.5,dy:.4,sy:1.008,tail:.87,tailY:-.55}),
    flyB:drawing('flying','split','reachA',{dx:-.3,rise:3.5,tail:.9,tailY:-1.0}),
    skid:drawing('down','brake','skid',{dx:2.1,dy:1.6,tilt:7.5,sx:1.055,sy:.93,tail:.66,tailY:1.65}),
    recoil:drawing('front','gather','stand',{dx:.65,dy:-.3,tilt:3.3,sx:.985,sy:1.023,tail:.57,tailY:-2}),
    waveUp:drawing('front','waveUp','stand',{dx:-.8,dy:.4,tilt:-5,tail:.67,tailY:-1.6,gaze:.2}),
    waveIn:drawing('front','waveIn','stand',{dx:.35,dy:.6,tilt:-2.4,tail:.7,tailY:1.6,gaze:.2}),
    wind:drawing('front','gather','crouch',{dx:1.2,dy:1.3,tilt:5.2,sx:1.035,sy:.944,tail:.6}),
    danceL:drawing('front','wide','kick',{dx:-2,dy:.5,tilt:-7,tail:.65,tailY:-2.8,happy:1,blush:.45}),
    danceR:drawing('front','wide','stand',{dx:2,dy:.5,tilt:7,sx:1.02,sy:.956,tail:.45,tailY:1.35,happy:1,blush:.45}),
    jump:drawing('front','wide','knees',{dy:-.6,tilt:-3,rise:7.7,sx:.987,sy:1.026,tail:.65,tailY:-2,happy:1,blush:.6}),
    nuzzle:drawing('front','tuck','crouch',{dx:-.6,dy:1.2,tilt:-6,sx:1.03,sy:.952,tail:.7,tailY:-2.4,happy:1,blush:.83}),
    nuzzleUp:drawing('front','wide','knees',{dx:.4,dy:-.4,tilt:2,rise:3.3,sx:.99,sy:1.02,tail:.72,tailY:1.4,happy:1,blush:.88}),
    held:drawing('front','wide','knees',{dy:-.3,tilt:-4,sx:.98,sy:1.04,tail:.65,tailY:-2.3})
  };


  function between(a,b,t) {
    if (t<=0) return a;
    if (t>=1) return b;
    return a.map((v,i)=>blend(v,b[i],t));
  }
  function sequence(keys,t) {
    if (t<=keys[0][0]) return D[keys[0][1]];
    for (let i=1;i<keys.length;i++) {
      const [end,name]=keys[i], [start,prev]=keys[i-1];
      if (t<=end) {
        const u=unit((t-start)/(end-start));
        return between(D[prev],D[name],blend(u,ease(u),.63));
      }
    }
    return D[keys[keys.length-1][1]];
  }
  const poses = {
    look:[[0,'idle'],[.29,'idle'],[.49,'peek'],[.79,'peek'],[1,'idle']],
    ready:[[0,'idle'],[.18,'idle'],[.52,'preload'],[.68,'preload'],[1,'contactA']],
    brakeA:[[0,'contactA'],[.28,'skid'],[.48,'skid'],[.70,'recoil'],[1,'idle']],
    brakeB:[[0,'contactB'],[.28,'skid'],[.48,'skid'],[.70,'recoil'],[1,'idle']],
    wave:[[0,'idle'],[.16,'peek'],[.28,'waveUp'],[.38,'waveIn'],[.48,'waveUp'],[.58,'waveIn'],[.69,'waveUp'],[.78,'waveUp'],[.9,'recoil'],[1,'idle']],
    dance:[[0,'idle'],[.14,'wind'],[.28,'danceL'],[.40,'danceR'],[.52,'danceL'],[.65,'danceR'],[.79,'danceL'],[.9,'recoil'],[1,'idle']],
    hops:[[0,'idle'],[.13,'wind'],[.29,'jump'],[.34,'jump'],[.47,'wind'],[.59,'jump'],[.66,'jump'],[.8,'wind'],[.91,'recoil'],[1,'idle']],
    pet:[[0,'idle'],[.15,'nuzzle'],[.3,'nuzzleUp'],[.43,'nuzzle'],[.56,'nuzzleUp'],[.68,'nuzzle'],[.85,'nuzzle'],[1,'idle']],
    land:[[0,'held'],[.42,'held'],[.58,'preload'],[.77,'recoil'],[1,'idle']]
  };
  // A full loop includes both support feet. Shared tangents carry the motion
  // through contact and keep each coordinate within its two surrounding poses.
  const runKeys = [
    [0,'contactA'], [.18,'squashA'], [.49,'pushA'], [.73,'flyA'],
    [1,'contactB'], [1.18,'squashB'], [1.49,'pushB'], [1.73,'flyB']
  ];
  const runSegments = runKeys.map(([time,name],i) => {
    const [lastTime,lastName] = runKeys[(i+runKeys.length-1)%runKeys.length];
    const [nextTime,nextName] = runKeys[(i+1)%runKeys.length];
    const before = (time-lastTime+2)%2, after = (nextTime-time+2)%2;
    const values = D[name];
    const slope = values.map((v,j) => {
      const left = (v-D[lastName][j])/before, right = (D[nextName][j]-v)/after;
      return left*right>0 ? 2*left*right/(left+right) : 0;
    });
    return {time,values,slope,after};
  });
  function runPose(progress) {
    const phase=progress%2;
    const index=runSegments.findIndex((s,i) => i===runSegments.length-1 || phase<runSegments[i+1].time);
    const from=runSegments[index], to=runSegments[(index+1)%runSegments.length];
    const t=unit((phase-from.time)/from.after), u=1-t;
    return from.values.map((v,j) => blend(v,to.values[j],t*t*(3-2*t))
      +from.after*t*u*(u*from.slope[j]-t*to.slope[j]));
  }
  // Short handles at an ear root or a wrist preserve the little corners of the ink line.
  const corners=new Map([[0,.62],[4,.40],[8,.31],[10,.34],[16,.43],[18,.39],[23,.37],[30,.6],[36,.36]]);
  function curve(points,closed,edged=false) {
    const count=points.length;
    const get=i=>closed?points[(i+count)%count]:points[bound(i,0,count-1)];
    const tangent=i=>{
      const a=get(i-1), b=get(i+1);
      const dx=b[0]-a[0],dy=b[1]-a[1],d=Math.hypot(dx,dy)||1;
      const k=edged?(corners.get(i)??1):1;
      return [k*dx/d,k*dy/d];
    };
    const dirs=points.map((_p,i)=>tangent(i));
    let s='M'+point(points[0]);
    for(let i=0;i<(closed?count:count-1);i++) {
      const j=(i+1)%count,a=points[i],b=points[j],dist=Math.hypot(b[0]-a[0],b[1]-a[1])*.348;
      s+='C'+point([a[0]+dirs[i][0]*dist,a[1]+dirs[i][1]*dist])+' '+
        point([b[0]-dirs[j][0]*dist,b[1]-dirs[j][1]*dist])+' '+point(b);
    }
    return s+(closed?'Z':'');
  }
  // Each paw is three cubic segments from the collar to the side of the torso.
  // These curves join directly into the belly, avoiding a second line at the shoulder.
  const arms = {
    rest:  [30.35,57.9,27.45,58.35,26.05,60,   24.4,62.15,25.85,63.45,27.6,63.65,  28.65,63.8,29.16,64.3,29.13,65.52],
    hello: [29.85,55.7,26.65,55.25,25.54,57.19, 24.19,59.49,26.09,61.24,28.11,62.97, 28.94,63.69,29.16,64.19,29.13,65.52],
    low:   [30.4,58.4,27.7,59.1,26.5,60.65,    25.4,62.1,25.95,63.5,27.7,63.85,       28.65,64,29.14,64.65,29.13,65.52]
  };
    return function makePainter(host) {
      host.innerHTML = `<svg class="jm-dog-svg" viewBox="20 0 64 82" focusable="false" aria-hidden="true" fill="#e4cca1" stroke="#211b16" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">
        <ellipse data-part="shadow" cx="51" cy="76.7" rx="16.4" ry="1.85" fill="#a48766" stroke="none" opacity=".2"/>
        <g data-part="facing" opacity="0">
          <g data-part="dust" fill="none" stroke="#d8b788" stroke-width="1.25" opacity="0">
            <path d="M0 0q1.5-3.7 4.8-2.3q2.4-3.6 5.6-1.8q2.6-.8 4.8 1.8M4.8-2.1q1.2-.9 2.2-1M10.2-.4q3.7.6 5.3-.7M18.4-4.9l1.2-.6"/>
          </g>
          <g data-part="figure">
            <path data-part="farFoot" fill="#dfc498"/>
            <path data-part="tail" d="M65 57q7-2 8 .6q.6 2.5-7.9 3.3Z"/>
            <path data-part="outline" d="M32 47C24 42 28 35 34 30C36 19 44 15 48 23Q54 23 58 25C66 18 73 15 76 22Q80 27 65 34Q68 38 67 42Q79 44 68 50L68 58Q70 64 57 68Q53 76 43 65L35 55Q24 57 29 49Z"/>
            <ellipse data-part="runBellyLight" cx="0" cy="0" rx="1" ry="1" fill="#fff0ce" stroke="none" opacity="0"/>
            <path data-part="farFold" d="M34 30Q39 23.2 48 23" fill="none"/>
            <path data-part="topFold" d="M57.7 24.8l2.4 1.2" fill="none"/>
            <path data-part="nearFold" d="M65.1 33.4q-1.2-2.3-2.7-3.5" fill="none"/>
            <path data-part="collar" d="M33.8 47.2C43 51.1 56 47.8 65.9 42.4" stroke="#fa8873" stroke-width="1.7" fill="none"/>
            <g data-part="face" transform="translate(44 38.2) rotate(-6)" fill="#211b16" stroke="none">
              <g data-part="eyes">
                <ellipse cx="-6.5" cy="-.2" rx="1.05" ry="1.12"/>
                <ellipse cx="7.3" cy="-.3" rx="1.13" ry="1.13"/>
              </g>
              <path data-part="happyEyes" d="M-8 .3Q-6.7-2.2-5.3.2M5.9.05Q7.35-2.15 8.75.05" fill="none" stroke="#211b16" stroke-width="1.24" opacity="0"/>
              <path d="M-1.43-.31C-1.33-1.45 1.19-1.49 1.47-.48C1.6.21.85 1.18.05 1.5C-.68 1.25-1.57.48-1.43-.31Z"/>
              <path data-part="mouth" d="M.05 1.2L0 2.45M-5.8 3.45C-5.2 4.65-1.35 4.38 0 2.45C1.15 3.88 4.75 4.06 6.25 3.06" fill="none" stroke="#211b16" stroke-width="1.25"/>
              <path data-part="blush" d="M-12 3.7l2.8.1m17.4-.2L11 3.2" stroke="#ed967b" stroke-width="1.55" opacity="0"/>
            </g>
          </g>
        </g>
        <g data-part="portrait" transform="translate(51.5 76) scale(1.10) translate(-46 -79)"
           fill="#e4cca1" stroke="#211b16" stroke-width="1.48">
          <g data-part="tapHeart">
          <path data-part="heart" visibility="hidden" opacity="0" class="jm-heart" fill="#fd7869"
                d="M46.1 32.45c-2.6-.55-9.7-5.35-10.2-10.9-.48-4.05 1.95-7.05 5.35-7.25 2.05-.15 3.55.95 4.8 2.55 1.35-1.7 2.8-2.65 4.75-2.45 3.2.2 5.82 3.05 5.5 6.95-.35 4.9-6.12 9.63-10.2 11.1z"/>
          </g>
          <g data-part="littleTail"><path d="M30 71.55c-1.6-.65-3.15-.1-3.3 1.05-.15 1.2 1.15 1.9 3.45 1.5Z"/></g>
          <path data-part="chest"/>
          <path data-part="belly"/>
          <ellipse data-part="tummy" cx="46.2" cy="70.1" rx="12.4" ry="6.85" stroke="none" fill="#fff1cf" opacity="0"/>
          <path data-part="ribs" fill="none" stroke="#775339" stroke-width=".88" opacity="0" d="M38 64.5q1.95 1.58 4.24 1.28 M38.7 67.36q1.77 1.29 3.63 1.1 M54.24 64.5q-1.95 1.58-4.24 1.28 M53.55 67.36q-1.77 1.29-3.63 1.1"/>
          <g data-part="hugPaws" opacity="0" stroke-width="1.4">
            <path data-part="hugLeft"/><path data-part="hugRight" transform="translate(92.4 0) scale(-1 1)"/>
          </g>
          <g data-part="littleHead">
            <path data-part="underChin" stroke="none" visibility="hidden"/>
            <path data-part="headOutline"/>
            <path data-part="earMarks" fill="none" d="M38.38 37.78q-.96.6-1.64 1.53 M54.31 37.92l.85 1.12 M30.78 47.58q1.1-2.55 2.5-3.95 M61.63 49.11q-2.24-2.63-3.29-5.43"/>
            <path data-part="neckBand" d="M32.72 57.86c6.65 2.45 20.18 3.24 26.46.2" stroke="#fa8873" stroke-width="1.62" fill="none"/>
            <g data-part="littleFace">
              <g data-part="dots" fill="#211b16" stroke="none"><circle cx="39.85" cy="46.15" r=".93"/><circle cx="52.15" cy="45.95" r=".93"/></g>
              <path data-part="lids" opacity="0" fill="none" stroke-width="1.14"/>
              <path d="M44.9 45.8q.35-.65 1.36-.66 1.08-.03 1.31.6.13.75-1.27 1.67-1.41-.81-1.4-1.61z" fill="#211b16" stroke="none"/>
              <path data-part="littleSmile" fill="none" stroke-width="1.25"/>
              <ellipse data-part="oh" cx="46.25" cy="50.15" rx="1.55" ry="1.65" fill="#f79c88" stroke-width="1.15" opacity="0"/>
              <g data-part="cheeks" fill="#e89680" stroke="none" opacity="0"><ellipse cx="35.95" cy="49.45" rx="1.5" ry=".6"/><ellipse cx="56.25" cy="49.2" rx="1.5" ry=".6"/></g>
            </g>
          </g>
          <path data-part="armL" visibility="hidden"/><path data-part="armR" visibility="hidden"/>
          <g data-part="snooze" visibility="hidden" fill="#777d9f" stroke="none" font-family="system-ui,sans-serif" font-weight="650">
            <text x="61" y="35.5" font-size="4.2" class="jm-z1">z</text><text x="65" y="32" font-size="5" class="jm-z2">Z</text>
          </g>
        </g>
      </svg>`;
      const part=Object.fromEntries(Array.from(host.querySelectorAll('[data-part]'), el=>[el.dataset.part,el]));
      const lastAttrs=Object.fromEntries(Object.keys(part).map(key=>[key,{}]));
      const attr=(key,name,value)=>{
        if(lastAttrs[key][name]!==value){part[key].setAttribute(name,value);lastAttrs[key][name]=value;}
      };
      const drawPath=(key,p,closed=false,edged=false)=>attr(key,'d',curve(p,closed,edged));
      let mode='quiet',age=0,now=0,blinkAge=1;
      let previousWeight,amount=0,thin=0,head,body,restingHead;
      let puff=0, previousPuff=-1, turn=0, no=0;
      const dragUp=0;
  let displayedTouch=null, sourceTouch=null, displayedId=null;
  function pawPoints(shape,strength) {
    return arms.rest.map((coord,i)=>blend(coord,arms[shape][i],strength));
  }
  // The paws keep a soft, rounded tip throughout the lift. Start at the
  // chest, trace the small mitten, then join the ribcage at the same point.
  // The first coordinate pair is the inner end of the line, not a finger.
  const mitten = {
    out:    [32.2,57.55, 30.5,56.2,28.3,54.65,26.52,55.05, 23.15,55.8,24.12,59.43,26.22,60.78, 28.38,62.17,29.13,63.45,29.13,65.52],
    up:     [32.2,57.55, 30.05,56.42,29.55,52.25,26.91,52.12, 23.4,51.95,23.45,55.94,25.37,58.32, 27.83,61.37,29.13,62.48,29.13,65.52],
    cup:    [33.2,60.6, 32.91,58.7,32.33,55.15,29.75,55.01, 26.76,54.85,26.06,57.92,27.28,60.63, 28.21,62.69,29.13,63.4,29.13,65.52],
    cheek:  [33.56,61.5, 33.96,59.58,37.16,57.73,35.53,55.44, 33.92,53.17,30.9,54.44,29.61,57, 28.28,59.64,29.14,62.18,29.13,65.52],
    peek:   [33.9,60.92, 34.39,58.63,38.72,56.44,36.26,53.75, 34.21,51.51,31.11,53.9,29.8,56.33, 28.41,58.91,29.13,62.32,29.13,65.52],
    kiss:   [33.12,65.14, 35.99,64.98,40.93,65.71,40.58,62.13, 40.29,59.16,36.39,59.53,33.27,59.66, 30.07,59.8,29.19,62.53,29.13,65.52]
  };
  function softArm(shape,s,sweep,reach,base) {
    const raised = unit(s);
    const home=[32.2,57.55,...base];
    const mix=(a,b,p)=>a.map((x,j)=>blend(x,b[j],p));
    // Keep a curved route through the upright pose on the way in and out.
    let pts,cover=0;
    if(shape==='cheek'||shape==='peek'||shape==='kiss'){
      const a=unit(raised*1.22);
      const midway=shape==='kiss'?[32.1,63.5, 33.8,63.95,36.35,63.8,36.35,61.38, 36.35,58.47,32.85,57.33,30.34,58.84, 28.65,59.86,29.16,62.9,29.13,65.52]:mitten.cup;
      pts=mix(mix(home,midway,a),mix(midway,mitten[shape],a),a);
      cover=ease((a-.055)/.34);
    }else{
      const aim=shape==='hello'?[32.2,57.55,...arms.hello]:shape==='wave'?mitten.out:mitten.up;
      pts=mix(home,aim,raised);
    }
    // Tiny anticipation, with no stretch at the wrist.
    pts=mix(pts,mitten.out,.43*reach*(1-raised));
    for(let j=1;j<=7;j++){
      pts[2*j]+=.33*sweep*[0,.24,.78,1,1,1,.75,.28][j];
    }
    return {pts,cover};
  }
  function sampleTouch(reaction,t,greeting,id,gentle,hand) {
    if(displayedId!==id){
      sourceTouch=displayedTouch;
      displayedId=id;
    }
    const pose=hand?rubPose(hand,age):touchPose(reaction,t);
    const envelope=ease(t/.20)*(1-ease((t-.76)/.24));
    if(!hand){
      pose.tail=envelope*32*Math.sin(t*Math.PI*8);
      pose.blush=envelope*.55;
    }
    // Respond before the longer gesture reaches its first peak.
    const reach=hand?0:arc(age,0,.36);
    if(!hand) {
      pose.squash+=.083*arc(age,0,.19)-.024*arc(age,.10,.34);
      pose.nodY+=.7*arc(age,0,.20);
      pose.eyes=Math.max(pose.eyes,.9*reach);
    }
    if(gentle){
      // Reduced motion keeps the body grounded and lets the expression change.
      for(const ch of ['head','nodY','roll','lift','squash','face','sweepL','sweepR','tail','earL','earR'])pose[ch]=0;
      pose.left*=.32;pose.right*=.32;
    }
    const mix=ease(age/.18);
    for(const [i,side] of ['left','right'].entries()){
      const shape=reaction.paws[i],sweep=i?pose.sweepR:pose.sweepL;
      const base=pawPoints('hello',greeting);
      const paw=softArm(shape,pose[side],sweep,reach*(gentle?.42:1),base);
      const prev=sourceTouch?.[side+'Points'] || [32.2,57.55,...base];
      pose[side+'Points']=mix<1?paw.pts.map((x,j)=>blend(prev[j],x,mix)):paw.pts;
      pose[side+'Cover']=blend(sourceTouch?.[side+'Cover']||0,paw.cover,mix);
    }
    if(sourceTouch && mix<1){
      for(const ch of [...touchChannels,'blush','tail'])pose[ch]=blend(sourceTouch[ch],pose[ch],mix);
    }
    displayedTouch=pose;
    return pose;
  }
  // The belly stays planted as the paws fold in. Both sides use the
  // same flank landmark as frontBody, also at the lightest weight.
  function flankOffset() {
    return hipOffset(amount,thin)+puff*(2.82+thin*1.75-1.23*Math.max(0,amount));
  }
  function tuckedPaws() {
    // Fill up to the curved collar so no paw outline peeks through the chin.
    attr('underChin','visibility',no?'visible':'hidden');
    attr('ribs','visibility',no>.22?'hidden':'visible');
    const close=ease((no-.22)/.78);
    attr('hugPaws','opacity',num(ease((no-.25)/.46)));
    if(!close)return;
    const side=29.13-flankOffset();
    const reach=1-.18*thin-.07*Math.max(0,-amount)+.09*Math.max(0,amount);
    for (const [part,sign] of [['hugLeft',1],['hugRight',-1]]) {
      const x=side+4.86-1.05*thin, y=58.08+.14*sign*turn;
      const point=(u,v)=>num(x+u*reach*(.64+.36*close))+' '+num(y+1.5*(1-close)+v*(.62+.38*close));
      attr(part,'d','M'+point(0,0)+' C'+point(2.34,1.97)+' '+point(5.95,4.79)+' '+point(5.47,7.67)
        +' C'+point(4.93,10.93)+' '+point(1.03,10.75)+' '+point(-1.18,8.51));
    }
  }
  function pawPath(points, right) {
    const rootPoint=points.length===20?points.slice(0,2):null;
    if(rootPoint)points=points.slice(2);
    const pts=[];
    const hip=flankOffset();
    // In the tucked pose, round the shoulder directly into the flank.
    const side=29.13-hip, top=head.v[0]+2.1;
    const around=no ? [
      top-1.74,56.91, side+2.64,57.74, side+.95,60.29,
      side+.08,61.6, side-.18,62.82, side-.05,63.62,
      side+.03,64.41, side+.22,64.93, side,65.52
    ] : null;
    for(let i=0;i<arms.rest.length;i+=2) {
      // The short paw stays round as the shoulder and flank move apart.
      const spread=hip*(amount>0 && !rootPoint
        ? [.2,.52,.8,.91,1,1,1,1,1]
        : [.13,.28,.37,.4,.47,.54,.71,.97,1])[i/2];
      const heldIn=rootPoint && rootPoint[1]>58;
      const handIn=heldIn ? .61 : 1;
      const drape=heldIn?[.5,.5,.48,.48,.45,.35,.22,.05,0]:[.87,.75,.61,.55,.4,.31,.18,.05,0];
      const upper=(head.side*handIn-hip*(amount>0 && !rootPoint ? .2 : .13));
      let x=points[i]-spread-upper*drape[i/2];
      let y=points[i+1]-(i===12?.18:i===14?.12:0)*Math.max(0,amount);
      if(around) {
        x=blend(x,around[i],no);
        y=blend(y,around[i+1],no);
      }
      pts.push(num(right?92.4-x:x)+' '+num(y));
    }
    const base=(rootPoint?rootPoint[0]:32.2)-head.side*(rootPoint && rootPoint[1]>58 ? .61 : 1);
    const joint=blend(base,top,no);
    const shoulder=num(right?92.4-joint:joint)+' '+num(blend(rootPoint?rootPoint[1]:57.55,55.9,no));
    const forward='C'+pts.slice(0,3).join(' ')+'C'+pts.slice(3,6).join(' ')+'C'+pts.slice(6,9).join(' ');
    const back='C'+[pts[7],pts[6],pts[5]].join(' ')+'C'+[pts[4],pts[3],pts[2]].join(' ')+'C'+[pts[1],pts[0],shoulder].join(' ');
    return {shoulder,forward,back};
  }
  function paintPortrait(t,greeting,touch) {
    const env=ease(t/.20)*(1-ease((t-.76)/.24));
    const weight=name=>mode===name?env:0;
    const shy=weight('shy'),yawn=weight('yawn'),listen=weight('listen'),wave=weight('wave');
    const flying=mode==='held',landing=mode==='land';
    const swing=Math.sin(now*5.3),bounce=landing?Math.sin(Math.PI*unit((t-.45)/.55))*.095:0;
    const stretch=['quiet','sleep','eating','happy'].includes(mode)?1:flying?1.02:1+Math.sin(now*2.6)*.012-bounce;
    const waveTilt = wave * (-5 + 2 * Math.sin(age * 8));
    const angle=touch?touch.roll:flying?-5+2.4*swing:landing?-5*(1-ease(t/.56)):waveTilt;
    const nod=no?turn*5.4:touch?touch.head:shy*(4+2*Math.sin(age*8))+listen*(-10+2*swing)-yawn*6;
    attr('portrait','transform','translate(51.5 '+num(76-dragUp-(touch?touch.lift:0))+') scale(1.10) scale('+num(1+(touch?touch.squash:bounce)*.55)+' '+(touch?1-touch.squash:stretch).toFixed(3)+') translate(-46 -79) rotate('+num(angle)+' 46 '+(wave || touch ? 79 : 37)+')');
    // Nod into the shoulders. Turn at cheek height so the trailing
    // shoulder never has to stretch up to meet the moving collar.
    const headPose=no
      ? 'translate('+num(turn*1.19)+' '+num(no*2.46)+') rotate('+num(nod)+' 46 50) translate(0 50) scale(1 '+(1-.094*no).toFixed(3)+') translate(0 -50)'
      : 'rotate('+num(nod)+' 46 58) translate(0 '+num(touch?touch.nodY:shy*.7-yawn*.7)+')';
    attr('littleHead','transform',headPose);
    attr('littleFace','transform','translate('+num(no?turn*(3.2-.62*thin):touch?touch.face:-listen*1.3)+' '+num(yawn*.55+no*2.64)+')');
    const shut=no?no:touch?touch.eyes:mode==='sleep'||mode==='happy'?1:mode==='quiet'||mode==='eating'?0:Math.max(shy*.91,yawn,blinkAge<.19?Math.sin(Math.PI*blinkAge/.19):0)*(flying?0:1);
    attr('lids','d',no?'M38.5 45.3l2.4 1.25-2.35 1.18 M53.5 45.2l-2.4 1.24 2.36 1.17':mode==='happy'||touch?'M38.2 46.6q1.65-2.1 3.35-.1 M50.5 46.35q1.65-2.1 3.35-.1':'M38.2 46.2q1.7 1.7 3.35 0 M50.5 46q1.65 1.7 3.35 0');
    attr('dots','opacity',num(1-shut));attr('lids','opacity',num(shut));
    attr('dots','transform','translate(46 46) scale('+(flying?1.19:1)+' '+num(flying?1.19:1-.73*shut)+') translate(-46 -46)');
    const opened=touch?touch.mouth:flying||mode==='eating'?1:Math.max(yawn,landing?1-ease(t/.55):0);
    attr('oh','opacity',num(opened));attr('oh','ry',num(mode==='eating'?1.15+.48*Math.sin(now*11):1.58+1.15*yawn));
    attr('littleSmile','opacity',num(1-opened));attr('cheeks','opacity',num(Math.max(touch?touch.blush:shy*.40,amount*.26,no*.78,puff*.32)));
    const tick=touch?touch.tail:mode==='quiet'?0:(flying?21:shy?12:6)*Math.sin(now*(flying?15.7:4.1));
    attr('littleTail','transform','translate('+num(-hipOffset(amount,thin)*1.1+thin*.85-puff*(3.8+thin*2.1-2.5*Math.max(0,amount)))+' 0) rotate('+num(tick)+' 30 72)');
    const welcome=flying?1:mode==='quiet'||mode==='happy'||mode==='eating'?greeting:0;
    const resting=pawPoints(welcome?'hello':'low',Math.max(welcome,listen*.5));
    tuckedPaws();
    const restingLeft=shy||yawn?softArm('cheek',shy*(.8+.12*Math.sin(age*9))+yawn*.9,0,0,resting):null;
    const restingRight=shy?softArm('cheek',shy*(.8+.12*Math.sin(age*9+.8)),0,0,resting):
      wave?softArm('highFive',wave*(.8+.19*Math.sin(age*11)),1.7*wave*Math.cos(age*11),0,resting):null;
    const left=pawPath(touch?.leftPoints || restingLeft?.pts || resting,false);
    const right=pawPath(touch?.rightPoints || restingRight?.pts || (listen?arms.rest:resting),true);
    const needsChest=touch || restingLeft || restingRight;
    // Bridge the collar to the chest under the two independent forepaws.
    // This stays behind the head, including when the chin tips upward.
    if(needsChest) {
      const dy=touch?touch.nodY:shy*.7-yawn*.7;
      const a=nod*Math.PI/180, c=Math.cos(a), s=Math.sin(a);
      const chin=(x,y)=>num(46+(x-46)*c-(y-58+dy)*s)+' '+num(58+(x-46)*s+(y-58+dy)*c);
      const inset=Math.max(0,-amount)*2.95+thin*4.18;
      const l=31+inset,r=61-inset;
      attr('chest','d','M'+chin(head.v[0],57.7)+' Q'+l+' 59 '+l+' 64 L'+l+' 68 '+r+' 68 '+r+' 64 Q'+r+' 59 '+chin(head.v[42],57.89));
    } else attr('chest','d','');
    attr('belly','d','M'+left.shoulder+left.forward+body+right.back+(needsChest?'':'Q46 52 '+left.shoulder+'Z'));
    // When a paw reaches the face its tip belongs in front of the cheek.
    for (const [key,paw,cover] of [['armL',left,touch?.leftCover ?? restingLeft?.cover ?? 0],['armR',right,touch?.rightCover ?? restingRight?.cover ?? 0]]) {
      attr(key,'visibility',cover?'visible':'hidden');
      attr(key,'opacity',num(cover));
      if (cover) attr(key,'d','M'+paw.shoulder+paw.forward);
    }
  }



      return function draw(action,seconds,length,weight,hungry,greeting,heartOpacity,reaction=petReactions[0],strokeId=reaction,gentle=false,hand=null,tapAge=Infinity,roundness=0,refusal=0) {
        mode=action;age=seconds;now=seconds;blinkAge=(seconds+.85)%3.2;
        const t=unit(seconds/length);
        no=mode==='refuse' ? refusal : 0;
        // Keep one small, slow head shake for a deliberate tap in reduced motion.
        turn=no*(gentle ? .55*Math.sin(2*Math.PI*seconds/length) : Math.sin(2*Math.PI*seconds/.445));
        puff=roundness*(1+(gentle?0:.055*no*Math.cos(2*Math.PI*seconds/.445)));
        if(previousWeight!==weight) {
          previousWeight=weight;amount=bodyAmount(weight);
          thin=ease((6-weight)/1.5);
          previousPuff=-1;
          head=faceShape(amount,thin);
          restingHead=cheekLine(head);
          attr('earMarks','d',head.folds);
          attr('neckBand','d',head.collar);
          attr('underChin','d',head.collar+' L'+(head.v[42]-.9)+' 55 '+(head.v[0]+1)+' 55 Z');
          attr('cheeks','transform','translate(46 49) scale('+(1+.17*amount-.12*thin).toFixed(3)+' 1) translate(-46 -49)');
        }
        if(previousPuff!==puff) {
          previousPuff=puff;
          body=frontBody(amount,thin,puff);
          attr('ribs','opacity',num(.59*thin*thin*(1-unit(puff))));
          attr('tummy','opacity',num(.67*puff));
          attr('tummy','rx',num((12.5+2.2*amount-1.48*thin)*(.8+.2*puff)));
          attr('tummy','ry',num(5.1+1.45*puff));
        }
        const tapped=mode==='pet' && tapAge<1.25;
        const heart=tapped?Math.max(heartOpacity,1-ease((tapAge-.88)/.37)):heartOpacity;
        attr('heart','visibility',heart>0?'visible':'hidden');
        attr('heart','opacity',num(heart));
        const size=gentle?.75:.79+.16*arc(tapAge,0,.38);
        attr('tapHeart','transform',tapped?'translate(46 32) scale('+num(size)+') translate(-46 -32)':'');
        attr('snooze','visibility',mode==='sleep'?'visible':'hidden');
        const running=mode==='run'||(mode==='ready'&&t>.26)||(mode==='brake'&&t<.76);
        attr('facing','opacity',running?1:0);attr('portrait','opacity',running?0:1);
        const touch=mode==='pet'?sampleTouch(reaction,t,greeting,strokeId,gentle,hand):null;
        if(!touch){displayedTouch=null;sourceTouch=null;displayedId=null;}
        if(!running) {
          const movingEars=hand && touch && !gentle;
          attr('headOutline','d',no?cheekLine(head,-1.22*turn,1.22*turn,no*thin):movingEars?cheekLine(head,num(touch.earL),num(touch.earR)):restingHead);
          paintPortrait(t,greeting,touch);
          attr('littleSmile','d',no>.45?'M46.2 47.2v1.22 M43.4 49.66q1.27.55 2.8-1.24 1.27 1.72 2.75 1.1':(hungry||thin>.82 && puff<.2)&&greeting<.5&&mode==='quiet'?'M46.2 47.2v1.65 M43.1 50.5q3.1-2.6 6.2 0':'M46.2 47.1v1.5 M39.5 48.65c.75 2.5 5.05 2.3 6.7-.2 1.35 2.45 5.7 2.7 6.5-.05');
          const lift=touch?touch.lift:0;
          attr('shadow','rx',16.5+amount*2.2-thin*3.6-lift*.32+2.8*puff);attr('shadow','opacity',.11-lift*.005);return;
        }
        const runProgress=age/strideSeconds;
        const vector=mode==='run'?runPose(runProgress):sequence(mode==='ready'?poses.ready:poses.brakeA,t);
    let offset=0;
    // Follow the tilt of the jaw. The first 19 landmarks are the head;
    // the three folds and the collar use the same shifts as their roots.
    const spread=amount*(amount>0?1:.87)-thin*.19;
    const dx=vector[36]-vector[0],dy=vector[37]-vector[1];
    const span=Math.max(1,Math.hypot(dx,dy)),ux=dx/span,uy=dy/span;
    const deltas=[-1.74,-3.86,-3.64,-2.68,-2.1,-2,-1.8,-1.55,-1.42,0,
                   1.42,1.55,1.8,2,2.04,2.11,2.48,3.78,1.74,
                   1.59,1.4,1.15,.65,.26];
    const links=[-2.1,-1.95,-1.6,-1.42,1.42,1.42,1.47,2.48,2.25,2.08,-1.74,-.84,.84,1.74];
    function take(n) {
      const a=[];
      for(let i=0;i<n;i++){
        const j=offset/2,x=vector[offset++],y=vector[offset++];
        const belly=ease((y-44)/14)*ease((74-y)/10);
        let w=0,h=0;
        if(j<24)w=deltas[j];
        if(j>=36 && j<=40){
          w=[-.25,-.52,-1.04,-1.48,-1.68][j-36];
          // Give the swinging paw clearance below a wider cheek.
          const swing=ease((49.4-vector[81])/5.3)*Math.max(0,amount);
          w-=[0,.5,1.35,1.57,.68][j-36]*swing;
          h=[0,1.5,2.68,3.1,2.9][j-36]*swing;
        }
        if(j>=41 && j<=54)w=links[j-41];
        if(j===52 || j===53)h=amount*.92;
        const k=spread*w;
        const waist=thin*ease((y-50)/8)*ease((68-y)/7);
        a.push([51+(x-51)*(1+.15*amount*belly-.17*waist+.125*puff*belly)+k*ux-h*uy,
                y+(1.30*amount+1.45*puff)*belly+k*uy+h*ux]);
      }
      return a;
    }
    const outline=take(41);
    drawPath('outline',outline,true,true);
    // Keep the light fur inside the moving flanks rather than fixed on the screen.
    const right=outline[24], left=outline[35], lower=outline[30];
    const midX=(right[0]+left[0])/2, midY=(right[1]+left[1])/2;
    const centreX=midX*.56+lower[0]*.44, centreY=midY*.56+lower[1]*.44;
    attr('runBellyLight','transform','matrix('+[
      (right[0]-left[0])*.19,(right[1]-left[1])*.19,
      (lower[0]-midX)*.20,(lower[1]-midY)*.24,centreX,centreY
    ].map(num).join(' ')+')');
    attr('runBellyLight','opacity',num(Math.max(0,amount)*.08+puff*.59));
    drawPath('farFold',take(4));drawPath('topFold',take(3));drawPath('nearFold',take(3));
    const collar=take(4);attr('collar','d','M'+point(collar[0])+'C'+collar.slice(1).map(point).join(' '));
    drawPath('tail',take(6),true);
    const [fx,fy,faceAngle,rise,sx,sy,happy,blush,farX,farY]=vector.slice(offset);
    // A small rounded paw grows out of the far hip. The body masks its root as the legs pass.
    const toeX=farX+(farX-51)*amount*.065, toeY=farY+.45*amount;
    const legAngle=Math.atan2(toeY-57,toeX-52)*180/Math.PI;
    const reach=Math.hypot(toeX-52,toeY-57);
    attr('farFoot','d',`M0 -4.7 Q${num(reach*.54)} -4.4 ${num(reach)} -2.75
      C${num(reach+3.4)} -2.6 ${num(reach+3.4)} 1.65 ${num(reach+.5)} 2.5
      Q${num(reach*.5)} 4.95 0 4.9Z`);
    attr('farFoot','transform','translate(52 57) rotate('+num(legAngle)+')');
    const rest=mode==='look' || mode==='wave';
    const breath=rest?Math.sin(now*2.6)*.0065:0;
    const height=dragUp+rise;
    const stretchX=(sx-breath*.45).toFixed(4),stretchY=(sy+breath).toFixed(4);
    const runBlend = mode==='run' ? 1 : mode==='ready' ? ease(t) : 1-ease(t);
    const lean = -4.5*runBlend;
    attr('figure','transform','rotate('+num(lean)+' 51 76) translate(0 '+num(5-height)+') translate(51 71) scale('+stretchX+' '+stretchY+') translate(-51 -71)');
    attr('face','transform','translate('+num(fx)+' '+num(fy)+') rotate('+num(faceAngle)+')');
    const blink=blinkAge<.17?Math.sin(Math.PI*blinkAge/.17):0;
    attr('eyes','transform','scale(1 '+num(Math.max(.08,1-.94*blink))+')');
    attr('eyes','opacity',num(1-happy));attr('happyEyes','opacity',num(happy));attr('blush','opacity',num(blush));
    attr('shadow','rx',num((16.5+amount*1.7+(.99-sy)*11)/(1+height*.026)));
    attr('shadow','opacity',num(.215/(1+height*.076)));
    let dustOpacity=0;
    if(mode==='run' || mode==='brake') {
      const frac=mode==='run'?runProgress%1:t;
      const u=unit((frac-.18)/.82);
      const travel=6.8;
      const at=mode==='run'?58.8+u*travel:60.2+u*5;
      const grow=.50+.38*u;
      dustOpacity=(mode==='run'?.67:.48)*ease(u/.20)*(1-ease((u-.36)/.64));
      attr('dust','transform','translate('+num(at)+' '+num(76.2-u*.65)+') scale('+num(grow)+' '+num(.65+u*.28)+')');
    }
    attr('dust','opacity',num(dustOpacity));
  
      };
    };
  })();
  function injectStyles() {
    if (document.getElementById('jm-pet-styles')) return;
    const style = document.createElement('style');
    style.id = 'jm-pet-styles';
    style.textContent = `
      #jm-pet-root {
        --jm-top: env(safe-area-inset-top, 0px);
        --jm-bottom: env(safe-area-inset-bottom, 0px);
        --jm-left: env(safe-area-inset-left, 0px);
        --jm-right: env(safe-area-inset-right, 0px);
        position: fixed;
        right: calc(24px + var(--jm-right));
        bottom: calc(92px + var(--jm-bottom));
        z-index: 9999;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 14px;
        line-height: 1.45;
        text-align: left;
        letter-spacing: normal;
        -webkit-text-size-adjust: 100%;
        -webkit-user-select: none;
        user-select: none;
      }
      #jm-pet-root *, #jm-pet-root *::before, #jm-pet-root *::after { box-sizing: border-box; }
      #jm-pet-root button {
        margin: 0;
        min-width: 0;
        box-shadow: none;
        text-shadow: none;
        text-indent: 0;
        font-family: inherit;
        line-height: inherit;
        letter-spacing: inherit;
        white-space: normal;
        -webkit-appearance: none;
        appearance: none;
        -webkit-tap-highlight-color: transparent;
        touch-action: manipulation;
      }
      #jm-pet-root .jm-title-wrap, #jm-pet-root .jm-link-btn {
        width: auto;
        height: auto;
        border-radius: 5px;
      }
      #jm-pet-root .jm-badge, #jm-pet-root .jm-stage-dog {
        -webkit-touch-callout: none;
        touch-action: none;
      }
      #jm-pet-root .jm-scrollable .jm-stage-dog { touch-action: pan-y pinch-zoom; }
      #jm-pet-root button:focus-visible {
        outline: 2px solid #aa5942;
        outline-offset: 2px;
      }
      #jm-pet-root [hidden] { display: none !important; }

      /* 悬浮小鸡毛本体（支持拖动） */
      .jm-badge {
        position: relative;
        width: 74px;
        height: 84px;
        padding: 0;
        border: 0;
        border-radius: 12px;
        background: transparent;
        cursor: grab;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: transform 0.22s ease;
      }
      #jm-pet-root.jm-open.jm-covered .jm-badge { opacity: 0; pointer-events: none; }
      #jm-pet-root.jm-dragging .jm-badge {
        cursor: grabbing;
        transform: translateY(-7px) rotate(-5deg);
      }
      .jm-badge-svg-wrap {
        transition: transform .18s ease;
        width: 100%;
        height: 100%;
        pointer-events: none;
      }
      .jm-badge-pill {
        position: absolute;
        bottom: -12px;
        left: 50%;
        transform: translateX(-50%);
        opacity: 0;
        background: #d68b67;
        color: #fff;
        font-size: 10px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 999px;
        white-space: nowrap;
        box-shadow: 0 3px 8px rgba(180, 115, 80, 0.28);
        pointer-events: none;
      }
      #jm-pet-root.jm-open .jm-badge-pill,
      #jm-pet-root.jm-dragging .jm-badge-pill { opacity: 1; }
      .jm-badge.jm-sleeping .jm-badge-pill {
        background: #838bb0;
      }
      .jm-badge-dot {
        position: absolute;
        top: 2px;
        right: 2px;
        width: 12px;
        height: 12px;
        border-radius: 50%;
        background: #ef6f6c;
        border: 2px solid #fff;
        display: none;
        animation: jm-pulse 1.5s infinite;
        pointer-events: none;
      }
      .jm-badge-dot.show { display: block; }

      /* 独立入口立即展开，不需要等待小狗身上的双击判定。 */
      #jm-pet-root .jm-entry {
        position: absolute;
        top: 100%;
        left: 0;
        width: 100%;
        height: 42px;
        padding: 0;
        border: 0;
        background: transparent;
        display: flex;
        justify-content: center;
        align-items: flex-start;
        cursor: pointer;
      }
      .jm-entry span {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 12px;
        font-weight: 600;
        color: #894321;
        padding: 4px 10px;
        border-radius: 18px;
        background: #fff9ef;
        border: 1px solid #eec8ac;
        box-shadow: 0 3px 9px #92502a22;
      }
      .jm-entry svg { width: 16px; height: 16px; }
      .jm-entry:hover span, .jm-entry:focus-visible span { background: #ffead4; }
      #jm-pet-root.jm-open .jm-entry,
      #jm-pet-root.jm-dragging .jm-entry { visibility: hidden; }
      .jm-shade {
        position: fixed;
        inset: 0;
        background: rgba(51, 32, 23, .23);
        opacity: 0;
        pointer-events: none;
        touch-action: none;
        transition: opacity .2s ease;
      }
      #jm-pet-root.jm-open.jm-covered .jm-shade { opacity: 1; pointer-events: auto; }

      .jm-panel {
        position: fixed;
        z-index: 1;
        width: 312px;
        max-width: calc(100vw - 20px);
        max-height: calc(100vh - 20px);
        overflow-y: auto;
        overflow-x: hidden;
        overscroll-behavior: contain;
        background: rgba(255, 252, 247, 0.97);
        border: 1.5px solid rgba(218, 165, 118, 0.38);
        border-radius: 22px;
        padding: 14px;
        box-shadow: 0 16px 40px rgba(120, 82, 56, 0.18);
        backdrop-filter: blur(14px);
        color: #4a3728;
        opacity: 0;
        visibility: hidden;
        transform: scale(.94);
        transition: opacity .17s ease, transform .2s ease, visibility .2s;
        pointer-events: none;
      }
      .jm-panel.jm-sheet {
        width: 416px;
        border-radius: 26px;
        transform: translateY(calc(100% + var(--jm-bottom) + 12px));
      }
      .jm-panel.jm-sheet .jm-header {
        touch-action: none;
        cursor: grab;
      }
      .jm-panel.jm-sheet:not(.jm-compact) .jm-header { position: relative; }
      .jm-sheet .jm-header::before {
        content: "";
        position: absolute;
        top: 0;
        left: 50%;
        transform: translateX(-50%);
        width: 38px;
        height: 4px;
        border-radius: 4px;
        background: #dfc9b5;
      }
      .jm-sheet:not(.jm-tight) .jm-header { padding-top: 7px; }
      .jm-sheet:not(.jm-compact) .jm-stage { height: 180px; }
      .jm-sheet:not(.jm-compact) .jm-btn { min-height: 46px; font-size: 14px; }
      .jm-sheet .jm-close { background: #f9eee3; }
      .jm-sheet .jm-title-wrap { max-width: 42%; }
      #jm-pet-root.jm-open:not(.jm-dragging) .jm-panel {
        opacity: 1;
        visibility: visible;
        transition: opacity .18s ease, transform .26s cubic-bezier(.2,.8,.28,1);
        transform: translateY(var(--jm-pull, 0px));
        pointer-events: auto;
      }
      #jm-pet-root .jm-panel.jm-pulling { transition: none !important; }
      .jm-pulling .jm-header { cursor: grabbing; }

      .jm-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        margin: -6px -6px 6px 0;
      }
      .jm-title-wrap {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
        padding: 0;
        min-height: 34px;
        border: 0;
        background: transparent;
        cursor: pointer;
      }
      #jm-pet-root .jm-name {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 15px;
        font-weight: 700;
        color: #4a3525;
        cursor: pointer;
        border-bottom: 1px dashed rgba(175, 125, 85, 0.5);
      }
      .jm-status-tag {
        flex: none;
        margin-left: auto;
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 999px;
        color: #fff;
        font-weight: 600;
      }
      .jm-close {
        flex: none;
        width: 38px;
        height: 38px;
        border: 0;
        border-radius: 50%;
        background: transparent;
        font-size: 21px;
        color: #936a52;
        padding: 0;
        cursor: pointer;
      }
      .jm-close:active { background: #f8eadd; }

      .jm-stage {
        touch-action: manipulation;
        -webkit-tap-highlight-color: transparent;
        position: relative;
        height: 162px;
        box-sizing: border-box;
        padding: 7px 6px 2px;
        border-radius: 16px;
        background: linear-gradient(180deg, #fff6e8 0%, #fcebd8 100%);
        display: flex;
        flex-direction: column;
        gap: 2px;
        align-items: center;
        cursor: pointer;
        overflow: hidden;
        margin-bottom: 10px;
        transition: background 0.35s ease;
      }
      .jm-stage.jm-night {
        background: linear-gradient(180deg, #e7eaf6 0%, #dce1f2 100%);
      }
      .jm-stage-dog {
        width: 132px;
        max-width: 100%;
        flex: 1 1 0;
        min-height: 0;
        transition: transform 0.2s ease;
      }
      .jm-stage-dog.jm-squish {
        animation: jm-squish 0.45s ease;
      }
      .jm-speech {
        flex: 0 0 auto;
        line-height: 1.4;
        background: rgba(255, 255, 255, 0.94);
        color: #6b4e38;
        font-size: 12px;
        padding: 3px 10px;
        border-radius: 14px;
        text-align: center;
        overflow-wrap: anywhere;
        box-shadow: 0 2px 8px rgba(140, 95, 60, 0.1);
        max-width: 100%;
      }
      .jm-float-fx {
        position: absolute;
        font-size: 18px;
        pointer-events: none;
        animation: jm-float-up 0.9s ease-out forwards;
      }

      .jm-stats {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
        gap: 8px;
        margin-bottom: 8px;
        font-size: 12px;
      }
      .jm-stat-box {
        background: #faf1e6;
        border-radius: 10px;
        padding: 6px 9px;
      }
      .jm-stat-label {
        font-size: 11px;
        color: #815e46;
        margin-bottom: 2px;
      }
      .jm-stat-val {
        font-weight: 700;
        color: #5a3e2b;
      }

      .jm-digest-box {
        background: #f9efe5;
        border: 1px dashed rgba(208, 145, 98, 0.45);
        border-radius: 11px;
        padding: 7px 10px;
        margin-bottom: 10px;
        font-size: 12px;
        color: #7d5d45;
      }
      .jm-digest-box.active {
        background: #fff4e6;
        border-color: rgba(226, 152, 84, 0.65);
        color: #965e2e;
      }
      .jm-digest-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
      }
      #jm-digest-timer { font-variant-numeric: tabular-nums; }
      .jm-digest-bar-bg {
        margin-top: 5px;
        height: 5px;
        background: rgba(215, 165, 120, 0.25);
        border-radius: 999px;
        overflow: hidden;
        display: none;
      }
      .jm-digest-box.active .jm-digest-bar-bg { display: block; }
      .jm-digest-bar-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #f2b76e, #dd854c);
        transition: width 0.5s linear;
      }

      .jm-bar-wrap { margin-bottom: 11px; }
      .jm-bar-top {
        display: flex;
        justify-content: space-between;
        font-size: 12px;
        color: #77543b;
        margin-bottom: 4px;
      }
      .jm-bar-bg {
        height: 7px;
        background: #f0e2d5;
        border-radius: 999px;
        overflow: hidden;
      }
      .jm-bar-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(90deg, #f2c078, #dc8865);
        transition: width 0.35s ease;
      }

      .jm-actions {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 7px;
      }
      .jm-btn {
        border: 1px solid rgba(208, 145, 98, 0.35);
        background: #fff;
        color: #5b3f2c;
        border-radius: 11px;
        padding: 7px 6px;
        font-size: 13px;
        min-height: 38px;
        font-weight: 600;
        cursor: pointer;
        transition: transform .18s ease, background-color .18s ease, border-color .18s ease;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
      }
      .jm-btn.jm-dimmed { color: #896850; background: #fff9f2; }
      .jm-btn-primary {
        background: linear-gradient(135deg, #d87d4a, #bc5a43);
        color: #fff;
        border: none;
      }
      @media (hover: hover) {
        .jm-btn:hover {
          background: #fff4e8;
          border-color: #d68b67;
          transform: translateY(-1px);
        }
        .jm-btn-primary:hover {
          background: linear-gradient(135deg, #dc935d, #c67056);
          color: #fff;
        }
        .jm-close:hover { background: #f8eadd; }
      }
      .jm-btn:active { transform: scale(0.96); }

      .jm-tip {
        margin-top: 8px;
        font-size: 11px;
        color: #896349;
        text-align: center;
        text-wrap: balance;
      }

      .jm-footer-tools {
        margin-top: 8px;
        padding-top: 8px;
        border-top: 1px dashed rgba(205, 160, 125, 0.38);
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        gap: 6px;
        font-size: 10.5px;
      }
      .jm-link-btn {
        background: none;
        border: none;
        color: #805b42;
        cursor: pointer;
        padding: 0;
        min-height: 30px;
        font-size: 12px;
      }
      .jm-link-btn:hover { color: #d47f64; text-decoration: underline; }

      #jm-pet-root .jm-dog-svg { display: block; width: 100%; height: 100%; pointer-events: none; }
      .jm-heart {
        transform-box: fill-box;
        transform-origin: center bottom;
        animation: jm-heart-float 2.8s ease-in-out infinite;
      }

      .jm-z1 { animation: jm-zzz 2.4s ease-in-out infinite; }
      .jm-z2 { animation: jm-zzz 2.4s ease-in-out 0.6s infinite; }

      #jm-pet-root .jm-sleeping .jm-dog-svg, #jm-pet-root .jm-night .jm-dog-svg {
        transform-origin: 50% 86%;
        animation: jm-sleep-breath 3.2s ease-in-out infinite;
      }
      @keyframes jm-sleep-breath {
        0%, 100% { transform: scale(1,1) }
        50% { transform: scale(1.018,.958) }
      }
      @keyframes jm-heart-float {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-0.8px); }
      }
      @keyframes jm-squish {
        0% { transform: scale(1, 1); }
        30% { transform: scale(1.13, 0.87); }
        65% { transform: scale(0.95, 1.06); }
        100% { transform: scale(1, 1); }
      }
      @keyframes jm-float-up {
        0% { opacity: 1; transform: translate(-50%, 0) scale(0.8); }
        100% { opacity: 0; transform: translate(-50%, -44px) scale(1.25); }
      }
      @keyframes jm-pulse {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.25); opacity: 0.7; }
      }
      @keyframes jm-zzz {
        0% { opacity: 0.35; transform: translateY(0); }
        50% { opacity: 0.95; }
        100% { opacity: 0.2; transform: translateY(-2px); }
      }

      @media (max-width: 600px) {
        #jm-pet-root { right: calc(16px + var(--jm-right)); bottom: calc(86px + var(--jm-bottom)); }
        .jm-badge { width: 68px; height: 78px; }
      }
      @media (max-width: 600px), (any-pointer: coarse) {
        .jm-btn { min-height: 44px; }
        .jm-close { width: 44px; height: 44px; }
        .jm-title-wrap, .jm-link-btn { min-height: 38px; }
      }
      /* 按实际可用空间切换，横屏和浏览器缩放时也能同时看见小狗与投喂按钮。 */
      .jm-panel.jm-compact { padding: 10px; }
      .jm-compact .jm-header {
        position: sticky;
        top: -10px;
        z-index: 1;
        background: #fffcf7;
        margin-bottom: 4px;
      }
      .jm-compact .jm-stage { height: 140px; margin-bottom: 6px; }
      .jm-compact .jm-stat-box { padding: 4px 7px; }
      .jm-compact .jm-digest-box { padding: 5px 7px; }
      .jm-compact .jm-bar-wrap, .jm-compact .jm-digest-box { margin-bottom: 7px; }
      .jm-compact .jm-footer-tools { margin-top: 4px; padding-top: 4px; }
      .jm-tight .jm-stage { height: 120px; }
      .jm-tight .jm-stage, .jm-tight .jm-stats, .jm-tight .jm-digest-box,
      .jm-tight .jm-bar-wrap { margin-bottom: 4px; }
      .jm-tight .jm-stat-box { padding: 2px 7px; }
      .jm-tight .jm-tip { margin-top: 3px; }
      .jm-tight .jm-footer-tools { margin-top: 2px; padding-top: 0; }
      .jm-panel.jm-wide {
        display: grid;
        width: 552px;
        padding-block: 8px;
        grid-template-columns: minmax(0, 1fr) minmax(238px, 52%);
        grid-template-areas:
          "header header"
          "stage stats"
          "stage digest"
          "stage bar"
          "stage actions"
          "tip tools";
        gap: 3px 12px;
      }
      .jm-wide .jm-header { grid-area: header; margin-bottom: 0; }
      .jm-wide .jm-close { height: 40px; }
      .jm-wide .jm-stage {
        grid-area: stage;
        height: auto;
        min-height: 145px;
        margin: 0;
        padding: 10px 6px 4px;
      }
      .jm-wide .jm-stage-dog { width: 148px; }
      .jm-wide .jm-stats { grid-area: stats; margin: 0; }
      .jm-wide .jm-stat-box { padding: 2px 7px; }
      .jm-wide .jm-digest-box { grid-area: digest; margin: 0; padding: 4px 7px; }
      .jm-wide .jm-digest-bar-bg { margin-top: 3px; height: 4px; }
      .jm-wide .jm-bar-wrap { grid-area: bar; margin: 0; }
      .jm-wide .jm-bar-top { margin-bottom: 2px; }
      .jm-wide .jm-actions { grid-area: actions; gap: 5px; }
      .jm-wide .jm-tip { grid-area: tip; margin: 0; align-self: center; }
      .jm-wide .jm-footer-tools { grid-area: tools; margin: 0; padding: 0; border: 0; }
      @media (prefers-reduced-motion: reduce) {
        #jm-pet-root *, #jm-pet-root *::before, #jm-pet-root *::after {
          animation: none !important;
          transition: none !important;
        }
      }
    `;
    document.head.appendChild(style);
  }

  function init() {
    if(document.getElementById('jm-pet-root')) return;
    injectStyles();

    let state = loadState();
    const initDigested = syncStateWithClock(state);
    let mood = 'idle';
    let moodTimer = null;
    let lastSleepFlag = isSleeping();

    const root = document.createElement('div');
    root.id = 'jm-pet-root';
    root.dataset.petVersion = '2026-12-15-adaptive-panel';
    root.innerHTML = `
      <button type="button" class="jm-badge" id="jm-badge"
              aria-controls="jm-panel" aria-expanded="false">
        <span class="jm-badge-dot" id="jm-badge-dot" aria-hidden="true"></span>
        <span class="jm-badge-svg-wrap" id="jm-badge-svg"></span>
        <span class="jm-badge-pill" id="jm-badge-pill" aria-hidden="true"></span>
      </button>

      <button type="button" class="jm-entry" aria-controls="jm-panel" aria-label="打开喂养面板">
        <span>
          <svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">
            <path d="M4 9a3 3 0 0 1 3-4 3.4 3.4 0 0 1 6 0 3 3 0 0 1 3 4" fill="#f8bb70"/>
            <path d="M2 9h16l-2.5 7h-11Z" fill="#f09c77"/>
            <path d="M8 12.4h4" stroke="#fff5e7" stroke-linecap="round"/>
          </svg>喂养
        </span>
      </button>
      <div class="jm-shade" aria-hidden="true"></div>
      <div class="jm-panel" id="jm-panel" role="region" aria-label="小狗喂养面板" aria-hidden="true" inert>
        <div class="jm-header">
          <button type="button" class="jm-title-wrap" title="修改小狗名字">
            <span class="jm-name" id="jm-name"></span>
            <span aria-hidden="true" style="font-size:13px;color:#946a4f;">✎</span>
          </button>
          <span class="jm-status-tag" id="jm-status-tag"></span>
          <button type="button" class="jm-close" aria-label="关闭喂养面板">×</button>
        </div>

        <div class="jm-stage" id="jm-stage">
          <div class="jm-speech" id="jm-speech" role="status"></div>
          <div class="jm-stage-dog" id="jm-stage-dog"></div>
        </div>

        <div class="jm-stats">
          <div class="jm-stat-box">
            <div class="jm-stat-label">当前体重</div>
            <div class="jm-stat-val" id="jm-weight-val"></div>
          </div>
          <div class="jm-stat-box">
            <div class="jm-stat-label">作息时间</div>
            <div class="jm-stat-val" style="font-size:11px;">23:00 睡 · 08:00 起</div>
          </div>
        </div>

        <div class="jm-digest-box" id="jm-digest-box">
          <div class="jm-digest-row">
            <span id="jm-digest-text"></span>
            <span id="jm-digest-timer" style="font-weight:700;"></span>
          </div>
          <div class="jm-digest-bar-bg">
            <div class="jm-digest-bar-fill" id="jm-digest-fill"></div>
          </div>
        </div>

        <div class="jm-bar-wrap">
          <div class="jm-bar-top">
            <span>饱腹度</span>
            <span id="jm-fullness-val"></span>
          </div>
          <div class="jm-bar-bg">
            <div class="jm-bar-fill" id="jm-bar-fill"></div>
          </div>
        </div>

        <div class="jm-actions">
          <button type="button" class="jm-btn jm-btn-primary" data-act="pet">摸摸头</button>
          <button type="button" class="jm-btn" data-act="kibble">🥣 狗粮 0.2斤</button>
          <button type="button" class="jm-btn" data-act="chicken">🍗 鸡胸 0.5斤</button>
          <button type="button" class="jm-btn" data-act="bone">🦴 肉骨 1.0斤</button>
        </div>

        <div class="jm-tip">双击摸头 · 轻划蹭蹭 · 长按悬浮小狗拖动</div>

        <div class="jm-footer-tools">
          <button type="button" class="jm-link-btn" id="jm-toggle-sleep">🌙 预览睡觉</button>
          <button type="button" class="jm-link-btn" id="jm-sim-starve" title="每满 24 小时没投喂减 0.2 kg，最低 4.5 kg">⏩ 3天未喂</button>
          <button type="button" class="jm-link-btn" id="jm-reset">↺ 重置</button>
        </div>
      </div>

    `;
    document.body.appendChild(root);

    const els = {
      panel: root.querySelector('#jm-panel'),
      entry: root.querySelector('.jm-entry'),
      header: root.querySelector('.jm-header'),
      shade: root.querySelector('.jm-shade'),
      close: root.querySelector('.jm-close'),
      name: root.querySelector('#jm-name'),
      statusTag: root.querySelector('#jm-status-tag'),
      speech: root.querySelector('#jm-speech'),
      stage: root.querySelector('#jm-stage'),
      stageDog: root.querySelector('#jm-stage-dog'),
      weightVal: root.querySelector('#jm-weight-val'),
      digestBox: root.querySelector('#jm-digest-box'),
      digestText: root.querySelector('#jm-digest-text'),
      digestTimer: root.querySelector('#jm-digest-timer'),
      digestFill: root.querySelector('#jm-digest-fill'),
      fullnessVal: root.querySelector('#jm-fullness-val'),
      barFill: root.querySelector('#jm-bar-fill'),
      badge: root.querySelector('#jm-badge'),
      badgeSvg: root.querySelector('#jm-badge-svg'),
      badgePill: root.querySelector('#jm-badge-pill'),
      badgeDot: root.querySelector('#jm-badge-dot'),
      toggleSleepBtn: root.querySelector('#jm-toggle-sleep'),
      feedBtns: root.querySelectorAll('.jm-btn[data-act="kibble"], .jm-btn[data-act="chicken"], .jm-btn[data-act="bone"]')
    };

    const views = [{host:els.badgeSvg,hit:els.badge},{host:els.stageDog,hit:els.stageDog}];
    const petButton=root.querySelector('[data-act="pet"]');
    let press=null, pendingTap=null;
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');
    let explicitStroke=false;
    const moves=[
      ['ready',.24],['run',14*strideSeconds],['brake',.38],['look',.8],
      ['wave',1.75],['listen',1.65],['shy',1.65],['yawn',2.1],['look',.8]
    ];
    const cycle=moves.reduce((sum,move)=>sum+move[1],0);
    const stillMoves=['wave','listen','shy','yawn','look'];
    let reaction=petReactions[0], strokeId=0, frameId=0;
    let hand=null;
    function singleInProgress(now){
      return mood==='happy' && now-strokeAt<reaction.ms;
    }
    function guideRub(now,point) {
      if(!hand){
        clearTimeout(moodTimer);
        mood='idle';
        hand={
          last:now,updated:now,x:0,y:0,goalX:0,goalY:0,trail:0,
          strength:0,energy:0,rest:0,phase:0,wag:0,guided:0
        };
        strokeAt=now;
        strokeId++;
        setSpeech('再蹭一会儿～');
      }
      hand.last=now;
      idleAt=now+60000;
      hand.hasPoint=!!point;
      if(point){
        hand.goalX=point.x;
        hand.goalY=point.y;
      }
    }

    function updateRub(now) {
      const gap=now-hand.last;
      const dt=Math.max(0,Math.min(80,now-hand.updated));
      hand.updated=now;
      // Integrate from elapsed time so touch events and screen refresh need not match.
      const follow=(value,goal,ms)=>value+(goal-value)*(-Math.expm1(-dt/ms));
      hand.guided=follow(hand.guided,hand.hasPoint?1:0,98);
      hand.phase+=dt*(.0042+.0017*hand.energy);
      const freeSway=.78*Math.sin(hand.phase-.25);
      const target=freeSway+(hand.goalX-freeSway)*hand.guided;
      hand.x=follow(hand.x,target,76);
      hand.y=follow(hand.y,hand.goalY*hand.guided,92);
      hand.trail=follow(hand.trail,hand.x,148);
      const speed=Math.min(1,Math.abs(hand.x-hand.trail)*2.5+Math.abs(target-hand.x));
      hand.energy=follow(hand.energy,speed,145);
      hand.wag+=dt*(.0068+.0066*hand.energy);
      hand.rest=follow(hand.rest,gap>150?1:0,145);
      // A still finger in the middle of a stroke is a pause, not a release.
      const restingOnDog=press?.phase==='rub';
      const releasing=!restingOnDog && gap>870;
      hand.strength=follow(hand.strength,releasing?0:1,releasing?155:95);
      if(releasing && (gap>1750 || hand.strength<.007)){
        hand=null;
        strokeAt=-Infinity;
        setSpeech(restSpeech());
      }
    }

    function contactPoint(e,hit) {
      const box=hit.getBoundingClientRect();
      const scale=Math.min(box.width/64,box.height/82);
      if(!scale)return null;
      const clamp=v=>Math.max(-1,Math.min(1,v));
      return {
        x:clamp((e.clientX-box.left-box.width/2)/(18*scale)),
        y:clamp((e.clientY-box.top-box.height/2-1.8*scale)/(14*scale))
      };
    }
    function strokeAtPoint(now,e,hit) {
      const point=contactPoint(e,hit);
      const intentionalRub=press?.phase==='rub';
      if(!point || isDragging || isSleeping() || (mood!=='idle'&&!singleInProgress(now)&&!intentionalRub))return;
      clearTap();
      if(!hand && !singleInProgress(now)){
        explicitStroke=true;
        tapAt=now;
        state.petCount+=1;
        state.lastVisit=Date.now();
        saveState(state);
      }
      guideRub(now,point);
      touchPet();
    }
    function startStroke(next,now) {
      reaction=next;
      hand=null;
      strokeAt=now;
      strokeId++;
      setTempMood('happy',reaction.ms);
      setSpeech(reaction.speech);
    }
    let idleAt=performance.now()+60000,strokeAt=-Infinity,wakeTimer=0;
    let tapAt=-Infinity;
    // One shared display weight for both views. Never write interpolation
    // frames to the feeding state or move the 60-second activity deadline.
    let displayKg=state.weight,fromKg=state.weight,toKg=state.weight,changeAt=0;
    function sampleWeight(now,instant) {
      if(state.weight!==toKg){
        fromKg=displayKg;toKg=state.weight;changeAt=now;
      }
      const u=instant?1:Math.min(1,(now-changeAt)/410);
      displayKg=u===1?toKg:fromKg+(toKg-fromKg)*u*u*(3-2*u);
      return displayKg!==toKg;
    }
    // This visual state is independent of saved body weight and digestion.
    let fullnessView=bellyLevel(state), startView=fullnessView, goalView=fullnessView, fillAt=-Infinity;
    const shakeMs=1290;
    let shakeAt=-Infinity, shakeEnd=-Infinity, riseAt=-Infinity, shakeFrom=0;
    function shakeStrength(now) {
      return blend(shakeFrom,1,ease((now-riseAt)/128))*ease((shakeEnd-now)/260);
    }
    function sampleBelly(now,instant) {
      const target=bellyLevel(state);
      if(target!==goalView) {
        startView=fullnessView;goalView=target;fillAt=now;
      }
      const progress=instant ? 1 : unit((now-fillAt)/620);
      fullnessView=progress===1 ? goalView : blend(startView,goalView,ease(progress));
      return progress<1;
    }
    function refuseMeal(message) {
      const now=performance.now();
      const ongoing=mood==='refuse' && now<shakeEnd;
      shakeFrom=ongoing?shakeStrength(now):0;
      if(!ongoing)shakeAt=now;
      riseAt=now;
      els.stageDog.classList.remove('jm-squish');
      shakeEnd=now+shakeMs;
      hand=null;
      strokeAt=-Infinity;
      idleAt=now+60000;
      setTempMood('refuse',shakeMs);
      render(message);
    }
    function touchPet(){idleAt=performance.now()+60000;if(!frameId)refreshPet();}
    function refreshPet(){
      clearTimeout(wakeTimer);
      if(frameId)cancelAnimationFrame(frameId);
      frameId=0;
      if(document.hidden)return;
      const now=performance.now(),left=idleAt-now;
      const open=root.classList.contains('jm-open'),sleeping=isSleeping();
      const hungry=getBodyStatus(state).isHungry,lightweight=reduced.matches;
      const resizing=sampleWeight(now,reduced.matches);
      const filling=sampleBelly(now,reduced.matches);
      const refusing=!sleeping && !isDragging && mood==='refuse';
      const refusal=refusing ? shakeStrength(now) : 0;
      if(hand){
        if(isDragging || sleeping || mood!=='idle' || !Number.isFinite(strokeAt))hand=null;
        else updateRub(now);
      }
      const since=now-strokeAt;
      const stroking=!!hand || (singleInProgress(now)&&!isDragging&&!sleeping);
      if(!stroking)explicitStroke=false;
      const free=!hand&&!sleeping&&!isDragging&&!press&&mood==='idle';
      let action='quiet',age=0,length=1,delay=Infinity;
      if(stroking){
        action='pet';length=reaction.ms/1000;age=since/1000;
      }else if(free&&left<=0){
        if(lightweight){
          action=stillMoves[Math.floor(-left/5500)%stillMoves.length];
          age=.72;length=1.8;delay=5500-((-left)%5500);
        }else{
          age=(-left/1000)%cycle;
          for(const [name,seconds] of moves){if(age<seconds){action=name;length=seconds;break;}age-=seconds;}
          delay=40;
        }
      }else if(free) delay=left;
      if(refusing){action='refuse';age=(now-shakeAt)/1000;length=shakeMs/1000;}
      // 动画帧之间通常只有 SVG 在变，避免反复触发宿主网页的 DOM 监听器。
      const data=root.dataset;
      const currentAction=sleeping?'sleep':isDragging?'held':action;
      const currentReaction=hand?rubReaction.name:stroking?reaction.name:'';
      if(data.petAction!==currentAction)data.petAction=currentAction;
      if(data.petReaction!==currentReaction)data.petReaction=currentReaction;
      if(data.fullness!==String(state.fullness))data.fullness=String(state.fullness);
      if(data.idleDeadline!==String(idleAt))data.idleDeadline=String(idleAt);
      views.forEach((v,i)=>{
        if(i&&!open)return;
        const held=!i&&isDragging;
        const greeting=press?.phase==='pending' || !!pendingTap;
        const heart=greeting || press?.phase==='rub' || (left>0 && (v.hovered||v.focused));
        const pose = held ? 'held' : sleeping ? 'sleep' : stroking ? 'pet' : mood==='idle' ? action : mood;
        const target = heart && !held && (!stroking || hand) && !refusing ? 1 : 0;
        // Interpolate from the current pose even when the pointer reverses mid-greeting.
        if (!v.draw) {
          v.draw=createPetPainter(v.host);
          v.greeting=0; v.from=0; v.goal=0; v.start=now;
        }
        if (v.goal!==target) {
          v.from=v.greeting; v.goal=target; v.start=now;
        }
        const progress=lightweight?1:Math.min(1,(now-v.start)/190);
        const eased=progress*progress*(3-2*progress);
        v.greeting=v.from+(v.goal-v.from)*eased;
        if (progress<1 && v.from!==v.goal) delay=Math.min(delay,25);
        const cycling=!lightweight&&(pose==='held'||pose==='eating'||pose==='happy');
        if (cycling) delay=Math.min(delay,50);
        const key=[pose,stroking?strokeId:0,displayKg,fullnessView,hungry,v.greeting].join('/');
        if (refusing||stroking||key!==v.key||cycling||(!lightweight&&action!=='quiet')) {
          const seconds=cycling ? now/1000 : age;
          v.draw(pose,seconds,length,displayKg,hungry,v.greeting,
            held ? 0 : v.greeting,hand?rubReaction:reaction,strokeId,lightweight&&!explicitStroke,hand,(now-tapAt)/1000,fullnessView,refusal);
        }
        v.key=key;
      });
      if(resizing || filling || refusing || stroking || (!lightweight && delay===25) || (!lightweight && free && left<=0 && action!=='quiet')){
        // A throttled frame callback can otherwise outlast the entire gesture.
        // The callback that fires first cancels its twin at the start of refreshPet.
        if(typeof requestAnimationFrame==='function')frameId=requestAnimationFrame(refreshPet);
        delay=frameId?50:20;
      }
      if(Number.isFinite(delay))wakeTimer=setTimeout(refreshPet,Math.max(1,Math.ceil(delay)));
    }
    // Only a mouse or hovering pen can greet without contact. All pressed
    // gestures use the same recognizer below, including on hybrid laptops.
    for(const v of views){
      let anchor=null,entered=0;
      v.resetHover=()=>{anchor=null;v.hovered=false;};
      v.hit.addEventListener('pointerenter',e=>{
        if(e.pointerType==='touch'||e.buttons||press)return;
        entered=performance.now();
        anchor=null;
        v.hovered=true;
        touchPet();
      });
      v.hit.addEventListener('pointerleave',e=>{
        if(e.pointerType==='touch'||!v.hovered)return;
        v.resetHover();
        touchPet();
      });
      v.hit.addEventListener('pointermove',e=>{
        if(e.pointerType==='touch'||e.buttons||press||isSleeping())return;
        const now=performance.now();
        if(!v.hovered){entered=now;v.hovered=true;}
        const box=v.hit.getBoundingClientRect();
        const scale=Math.min(box.width/64,box.height/82);
        if(!scale)return;
        const x=(e.clientX-box.left-box.width/2)/scale;
        const y=(e.clientY-box.top-box.height/2)/scale;
        // Give the cursor time to settle before treating a pass as petting.
        if(pendingTap || singleInProgress(now) || (!hand && (Math.abs(x)>22 || y < -12 || y>32))){
          anchor=null;
          touchPet();
          return;
        }
        if(!anchor || now-anchor.time>520 || (!hand && now-entered<135))anchor={x,y};
        anchor.time=now;
        if(hand || Math.hypot(x-anchor.x,y-anchor.y)>5.5)strokeAtPoint(now,e,v.hit);
        else touchPet();
      });
    }
    els.badge.addEventListener('focus',()=>{
      views[0].focused=!press && (!window.CSS?.supports?.('selector(:focus-visible)') || els.badge.matches(':focus-visible'));
      touchPet();
    });
    els.badge.addEventListener('blur',()=>{views[0].focused=false;touchPet();});
    root.addEventListener('click',touchPet,true);
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)cancelInput();
      refreshPet();
    });
    window.addEventListener('pageshow',refreshPet);
    reduced.addEventListener?.('change',refreshPet);

    // Both the fixed badge and the panel use CSS pixels in the visible viewport.
    const clampTo=(x,min,max)=>Math.max(min,Math.min(max,x));
    function viewportBounds(){
      const vv=window.visualViewport;
      const x=vv?.offsetLeft || 0,y=vv?.offsetTop || 0;
      const style=getComputedStyle(root);
      const inset=side=>8+(parseFloat(style.getPropertyValue('--jm-'+side))||0);
      return {
        left:x+inset('left'),top:y+inset('top'),
        right:x+(vv?.width || document.documentElement.clientWidth)-inset('right'),
        bottom:y+(vv?.height || window.innerHeight)-inset('bottom')
      };
    }
    // 记录拖动后在可移动范围内的比例，旋转屏幕或收起软键盘后仍靠近原来的角落。
    let badgeAnchor=null;
    function positionBadge(bounds,point){
      const dx=Math.max(0,bounds.right-bounds.left-els.badge.offsetWidth);
      const dy=Math.max(0,bounds.bottom-bounds.top-els.badge.offsetHeight-els.entry.offsetHeight);
      if(point){
        badgeAnchor={
          x:clampTo((point.x-bounds.left)/Math.max(1,dx),0,1),
          y:clampTo((point.y-bounds.top)/Math.max(1,dy),0,1)
        };
      }
      let x,y;
      if(!badgeAnchor){
        // 先恢复 CSS 的默认停靠位置，再处理缩放或键盘造成的临时遮挡。
        root.style.left=root.style.top=root.style.right=root.style.bottom='';
        const rect=root.getBoundingClientRect();
        x=clampTo(rect.left,bounds.left,bounds.left+dx);
        y=clampTo(rect.top,bounds.top,bounds.top+dy);
        if(x===rect.left && y===rect.top)return;
      }else{
        x=bounds.left+dx*badgeAnchor.x;
        y=bounds.top+dy*badgeAnchor.y;
      }
      root.style.right=root.style.bottom='auto';
      root.style.left=x+'px';
      root.style.top=y+'px';
    }
    let pull=null,returnFocus=null;
    function finishPull(cancel=false){
      if(!pull)return;
      const {id,distance}=pull;
      pull=null;
      if(els.header.hasPointerCapture?.(id))els.header.releasePointerCapture(id);
      els.panel.classList.remove('jm-pulling');
      els.panel.style.removeProperty('--jm-pull');
      if(!cancel && distance>=Math.min(84,els.panel.offsetHeight*.18))setPanelOpen(false);
    }
    function positionPanel(bounds=viewportBounds()){
      const {panel}=els, rect=root.getBoundingClientRect();
      const {left,top,right,bottom}=bounds;
      const width=Math.max(0,Math.floor(right-left)),height=Math.max(0,Math.floor(bottom-top));
      const wide=height<560 && width>=420;
      const sheet=!wide && width<560;
      if(!sheet)finishPull(true);
      // 隐藏时先应用正确的起始位置，首次打开也能从底边滑入。
      const opening=!root.classList.contains('jm-open');
      if(opening)panel.style.transition='none';
      panel.classList.toggle('jm-sheet',sheet);
      panel.classList.toggle('jm-compact',height<(sheet?620:600) || width<300);
      panel.classList.toggle('jm-wide',wide);
      panel.classList.toggle('jm-tight',!wide && height<525);
      panel.style.maxWidth=width+'px';
      panel.style.maxHeight=height+'px';
      // offsetWidth/Height ignore the opening animation's scale.
      const w=panel.offsetWidth,h=panel.offsetHeight,gap=12;
      panel.classList.toggle('jm-scrollable',panel.scrollHeight>panel.clientHeight);
      const roomLeft=rect.left-left-gap, roomRight=right-rect.right-gap;
      let x=(left+right-w)/2,y=(top+bottom-h)/2;
      let placement='center';
      if(sheet){
        placement='bottom';
        y=bottom-h;
      }else if(!wide && Math.max(roomLeft,roomRight)>=w){
        placement=roomLeft>=roomRight?'left':'right';
        x=roomLeft>=roomRight ? rect.left-gap-w : rect.right+gap;
        y=rect.top-top>bottom-rect.bottom ? rect.bottom-h+6 : rect.top-6;
      }else if(!wide && (rect.top-top>=h+gap || bottom-rect.bottom>=h+gap+12)){
        placement=rect.top-top>=h+gap?'above':'below';
        x=rect.left+(rect.width-w)/2;
        y=placement==='above'?rect.top-h-gap:rect.bottom+gap+12;
      }
      x=clampTo(x,left,right-w);
      y=clampTo(y,top,bottom-h);
      panel.style.left=x+'px';
      panel.style.top=y+'px';
      const covered=sheet || placement==='center';
      panel.dataset.placement=placement;
      panel.style.transformOrigin=covered?'center':
        clampTo(rect.left+rect.width/2-x,0,w)+'px '+clampTo(rect.top+rect.height/2-y,0,h)+'px';
      panel.setAttribute('role',covered?'dialog':'region');
      if(covered)panel.setAttribute('aria-modal','true');
      else panel.removeAttribute('aria-modal');
      if(opening)panel.style.transition='';
      root.classList.toggle('jm-covered',covered);
      els.badge.tabIndex=covered?-1:0;
      if(!opening && covered && document.activeElement===els.badge)els.close.focus({preventScroll:true});
    }
    function setPanelOpen(open) {
      const wasOpen=root.classList.contains('jm-open');
      if(open===wasOpen)return;
      if(open){
        returnFocus=document.activeElement===els.entry?els.entry:els.badge;
        updateDigestUI();
        positionPanel();
        els.panel.scrollTop=0;
      }else{
        finishPull(true);
        els.badge.tabIndex=0;
        views[1].resetHover();
      }
      root.classList.toggle('jm-open',open);
      els.badge.setAttribute('aria-expanded',String(open));
      if(!open && (els.panel.contains(document.activeElement) || document.activeElement===document.body)){
        returnFocus?.focus({preventScroll:true});
      }
      els.panel.setAttribute('aria-hidden',String(!open));
      els.panel.inert=!open;
      if(open && (root.classList.contains('jm-covered') || returnFocus===els.entry)){
        els.close.focus({preventScroll:true});
      }
      refreshPet();
    }
    let layoutFrame=0;
    function queueLayout(){
      if(layoutFrame)return;
      layoutFrame=requestAnimationFrame(()=>{
        layoutFrame=0;
        const bounds=viewportBounds();
        positionBadge(bounds);
        if(press?.phase==='drag')press.bounds=bounds;
        if(root.classList.contains('jm-open'))positionPanel(bounds);
      });
    }
    window.addEventListener('resize',queueLayout);
    window.addEventListener('pageshow',queueLayout);
    window.visualViewport?.addEventListener('resize',queueLayout);
    window.visualViewport?.addEventListener('scroll',queueLayout);
    queueLayout();
    if(window.ResizeObserver){
      new ResizeObserver(()=>{
        if(root.classList.contains('jm-open'))queueLayout();
      }).observe(els.panel);
    }
    els.entry.addEventListener('click',()=>{
      clearTap();
      setPanelOpen(true);
    });
    for(const target of [els.close,els.shade]){
      target.addEventListener('click',()=>{
        clearTap();
        setPanelOpen(false);
      });
    }
    els.shade.addEventListener('wheel',e=>e.preventDefault(),{passive:false});
    // 只有底部面板的标题区接收下拉，不抢小狗的轻划和内容区的纵向滚动。
    els.header.addEventListener('pointerdown',e=>{
      if(!els.panel.classList.contains('jm-sheet') || !e.isPrimary || e.button!==0 ||
         e.target.closest('button') || press || pull)return;
      try{els.header.setPointerCapture(e.pointerId);}catch{return;}
      pull={id:e.pointerId,y:e.clientY,distance:0};
      els.panel.classList.add('jm-pulling');
    });
    els.header.addEventListener('pointermove',e=>{
      if(pull?.id!==e.pointerId)return;
      pull.distance=Math.max(0,e.clientY-pull.y);
      els.panel.style.setProperty('--jm-pull',pull.distance+'px');
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture']){
      els.header.addEventListener(type,e=>{
        if(pull?.id===e.pointerId)finishPull(type!=='pointerup');
      });
    }
    els.panel.addEventListener('keydown',e=>{
      if(e.key!=='Tab' || !root.classList.contains('jm-covered'))return;
      const first=root.querySelector('.jm-title-wrap'),last=root.querySelector('#jm-reset');
      if(e.shiftKey?e.target===first:e.target===last){
        e.preventDefault();
        (e.shiftKey?last:first).focus();
      }
    });

    function spawnFloat(emoji) {
      const fx = document.createElement('span');
      fx.className = 'jm-float-fx';
      fx.textContent = emoji;
      fx.style.left = (42 + Math.random() * 18) + '%';
      fx.style.top = '45%';
      els.stage.appendChild(fx);
      setTimeout(() => fx.remove(), 900);
    }

    function setSpeech(text) {
      if(els.speech.textContent!==text)els.speech.textContent=text;
    }

    function restSpeech() {
      if(isSleeping())return '呼噜呼噜…早上 8 点见 💤';
      if(isFull(state))return '肚子饱饱的，摸摸我吧～';
      if(state.digestingJin>0)return `正在消化 ${state.digestingJin.toFixed(1)} 斤美食～`;
      if(getBodyStatus(state).isHungry)return '肚子咕咕叫，给我吃点东西吧～';
      return '汪！双击我，摸摸头吧～';
    }

    function triggerSquish() {
      els.stageDog.classList.remove('jm-squish');
      void els.stageDog.offsetWidth;
      els.stageDog.classList.add('jm-squish');
    }

    function updateDigestUI() {
      const now = Date.now();
      if (state.digestingJin > 0 && state.digestEndTime) {
        const remainMs = Math.max(0, state.digestEndTime - now);
        const totalMs = Math.max(1, state.digestEndTime - (state.digestStartTime || (state.digestEndTime - DIGEST_DURATION_MS)));
        const pct = Math.min(100, Math.max(0, ((totalMs - remainMs) / totalMs) * 100));

        els.digestBox.classList.add('active');
        els.digestText.textContent = `消化中：${state.digestingJin.toFixed(1)} / 1.0 斤`;
        els.digestTimer.textContent = `剩 ${formatCountdown(remainMs)}`;
        els.digestFill.style.width = `${pct.toFixed(1)}%`;
      } else {
        els.digestBox.classList.remove('active');
        els.digestText.textContent = isFull(state) ? '已经吃饱啦' : '单顿上限 1.0 斤';
        els.digestTimer.textContent = isFull(state) ? '等一等' : '可投喂';
        els.digestFill.style.width = '0%';
      }
    }

    function render(customSpeech) {
      const sleeping = isSleeping();
      const status = getBodyStatus(state);


      els.name.textContent = state.name;
      els.badge.setAttribute('aria-label', `${state.name}，单击或按空格打开喂养面板，双击或按回车摸摸头，轻划蹭蹭，长按拖动`);
      els.name.parentElement.setAttribute('aria-label',`修改小狗名字，当前叫${state.name}`);
      els.statusTag.textContent = status.label;
      els.statusTag.style.background = status.color;

      els.stage.classList.toggle('jm-night', sleeping);
      els.badge.classList.toggle('jm-sleeping', sleeping && !isDragging);

      refreshPet();

      if (isDragging) {
        els.badgePill.textContent = '🐾 飞起来啦';
      } else if (sleeping) {
        els.badgePill.textContent = '💤 睡觉中';
      } else if (state.digestingJin > 0) {
        els.badgePill.textContent = `⏳ ${formatKg(state.weight)}kg`;
      } else {
        els.badgePill.textContent = `${formatKg(state.weight)}kg`;
      }

      els.badgeDot.classList.toggle('show', !sleeping && status.isHungry);

      els.weightVal.textContent = `${formatKg(state.weight)} kg`;
      els.fullnessVal.textContent = `${round1(state.fullness)}%`;
      els.barFill.style.width = `${Math.min(100, Math.max(0, state.fullness))}%`;

      updateDigestUI();

      const cantEatMore = sleeping || isFull(state) || state.digestingJin >= MAX_MEAL_JIN;
      root.querySelector('#jm-sim-starve').hidden=state.digestingJin>0;
      els.feedBtns.forEach((btn) => btn.classList.toggle('jm-dimmed', cantEatMore));

      els.toggleSleepBtn.textContent = sleeping
        ? (sleepTestToggle ? '☀️ 退出睡觉预览' : '☀️ 预览清醒')
        : '🌙 预览睡觉';

      if (customSpeech) {
        setSpeech(customSpeech);
      } else if (sleeping || (mood==='idle' && !hand)) {
        setSpeech(restSpeech());
      }
    }

    function setTempMood(nextMood, duration = 1800) {
      mood = nextMood;
      clearTimeout(moodTimer);
      moodTimer = setTimeout(() => {
        mood = 'idle';
        render();
      }, duration);
    }

    function handlePet(point=null) {
      state.petCount += 1;
      state.lastVisit = Date.now();
      saveState(state);

      if (isSleeping()) {
        spawnFloat('💤');
        const dreamLines = [
          '呼噜…轻轻摸摸头好安心，不要吵醒我呀 💤',
          '吧唧嘴…梦里在和小白一起啃大肉骨… 💤',
          '晚安主人，明早 8 点见哦~ 💤'
        ];
        render(dreamLines[state.petCount % dreamLines.length]);
        return;
      }

      const next=petReactions[(state.petCount-1)%petReactions.length], now=performance.now();
      idleAt=now+60000;
      tapAt=now;
      if(hand || singleInProgress(now))guideRub(now,point);
      else startStroke(next,now);
      render();

    }

    function handleFeed(foodJin, emoji, foodName) {
      const mealTime = Date.now();
      syncStateWithClock(state, mealTime);
      if (isSleeping()) {
        spawnFloat('💤');
        render(`嘘~ ${state.name}睡着啦，明早 8 点醒来再喂吧 💤`);
        return;
      }

      // Check satiety first. A refused portion cannot restart either clock.
      if (isFull(state)) {
        refuseMeal('吃不下啦，肚子都圆了～');
        return;
      }
      const currentJin = state.digestingJin || 0;
      const remainCapacity = round1(MAX_MEAL_JIN - currentJin);

      if (remainCapacity <= 0) {
        refuseMeal('这顿已经吃满 1 斤啦，等我消化完吧～');
        return;
      }

      if (foodJin > remainCapacity) {
        refuseMeal(`装不下啦！这顿最多吃 1 斤，还能再吃 ${remainCapacity.toFixed(1)} 斤~`);
        return;
      }

      const now = mealTime;
      state.digestingJin = round1(currentJin + foodJin);
      state.digestStartTime = now;
      state.digestEndTime = now + DIGEST_DURATION_MS;
      state.fullness = Math.min(100, round1(state.fullness + foodJin * 55));
      state.feedCount += 1;
      state.lastFedAt = now;
      state.chargedDays = 0;
      state.fullnessAt = now;
      state.lastVisit = now;
      saveState(state);

      strokeAt=-Infinity;
      setTempMood('eating', 2000);
      triggerSquish();
      spawnFloat(emoji);

      if (isFull(state)) {
        render('吃饱啦，肚子圆滚滚～');
      } else if (state.digestingJin >= MAX_MEAL_JIN) {
        render(`炫完${foodName}刚好 1 斤！4小时消化完就长肉啦~`);
      } else {
        render(`啊呜！吃了${foodName}，还需消化4小时才会长胖哦~`);
      }
    }

    // Decide once per contact. A stroke cannot turn into a drag, and a
    // long press cannot produce a tap when the pointer is released.
    const pairMs=410, holdMs=360;
    function clearTap(){
      if(pendingTap)clearTimeout(pendingTap.timer);
      pendingTap=null;
    }
    function confirmPet(el,e){
      const hit=el===els.badge?els.badge:el===els.stage?els.stageDog:null;
      const point=hit && e ? contactPoint(e,hit) : null;
      if(el===els.badge && root.classList.contains('jm-open'))setPanelOpen(false);
      explicitStroke=true;
      handlePet(point && Math.abs(point.x)>.22 ? point : null);
    }
    function singleTap(el){
      clearTap();
      if(el===els.badge)setPanelOpen(!root.classList.contains('jm-open'));
      // 整个互动区都响应轻点，避免必须点中正在晃动的头部。
      if(isFull(state) && !isSleeping() && !isDragging){
        refuseMeal('我已经吃得饱饱啦～');
      }else if(el!==els.badge)refreshPet();
    }
    function tapPet(contact,e){
      const {el,type,second}=contact;
      if(second){
        confirmPet(el,e);
        return;
      }
      // The first tap gives immediate feedback. Open only if no second
      // press has started when the double-tap window expires.
      pendingTap={el,type,time:performance.now(),x:e.clientX,y:e.clientY};
      pendingTap.timer=setTimeout(()=>singleTap(el),pairMs);
      refreshPet();
    }
    function liftBadge(contact){
      if(press!==contact || contact.phase!=='pending')return;
      contact.phase='drag';
      contact.bounds=viewportBounds();
      isDragging=true;
      strokeAt=-Infinity;
      root.classList.add('jm-dragging');
      setPanelOpen(false);
      positionBadge(contact.bounds,{x:contact.left,y:contact.top});
      render();
    }
    function startContact(e){
      if(e.button!==0 || !e.isPrimary || press)return;
      const el=e.currentTarget,type=e.pointerType;
      const x=e.clientX,y=e.clientY;
      const second=pendingTap?.el===el && pendingTap.type===type &&
        performance.now()-pendingTap.time<=pairMs &&
        Math.hypot(x-pendingTap.x,y-pendingTap.y)<24;
      clearTap();
      const hit=el===els.badge ? el : els.stageDog.contains(e.target) ? els.stageDog : null;
      const contact=press={el,hit,type,x,y,second,id:e.pointerId,phase:'pending'};
      if(type==='touch')for(const v of views)v.resetHover();
      if(el===els.badge){
        const rect=root.getBoundingClientRect();
        contact.left=rect.left;
        contact.top=rect.top;
        contact.timer=setTimeout(()=>liftBadge(contact),holdMs);
      }
      // Keep following the hand outside the small SVG. Window listeners also
      // finish the gesture in embedded browsers where capture is unavailable.
      try{el.setPointerCapture(e.pointerId);}catch{}
      touchPet();
    }
    function trackContact(contact,e){
      const dx=e.clientX-contact.x,dy=e.clientY-contact.y;
      if(contact.phase==='pending'){
        // Allow for finger jitter during a long press and precision mouse input.
        const threshold=contact.hit ? (contact.type==='touch'?10:6) : 14;
        if(Math.hypot(dx,dy)<threshold)return;
        clearTimeout(contact.timer);
        const scrolling=contact.el===els.stage && contact.type==='touch' &&
          els.panel.classList.contains('jm-scrollable') && Math.abs(dy)>Math.abs(dx);
        contact.phase=contact.hit && !scrolling && !isSleeping() ? 'rub' : 'cancel';
      }
      if(contact.phase==='rub'){
        strokeAtPoint(performance.now(),e,contact.hit);
      }else if(contact.phase==='drag'){
        positionBadge(contact.bounds,{x:contact.left+dx,y:contact.top+dy});
      }
    }
    function moveContact(e){
      if(!press || press.id!==e.pointerId)return;
      if(press.type==='mouse' && !(e.buttons&1))finishContact();
      else trackContact(press,e);
    }
    function finishContact(e){
      const contact=press;
      if(!contact || (e && e.pointerId!==contact.id))return;
      clearTimeout(contact.timer);
      // A quick swipe can reach pointerup between two sampled moves.
      if(contact.phase==='pending' && e?.type==='pointerup')trackContact(contact,e);
      press=null;
      if(e?.type!=='pointerup')for(const view of views)view.resetHover();
      if(contact.phase==='drag'){
        isDragging=false;
        root.classList.remove('jm-dragging');
        render('落地啦！换个新角落继续陪你们~');
      }else if(contact.phase==='rub' && hand){
        hand.last=performance.now();
      }else if(contact.phase==='pending' && e?.type==='pointerup'){
        tapPet(contact,e);
      }
      // On blur there may be no matching pointerup or automatic release.
      if(!e && contact.el.hasPointerCapture?.(contact.id)){
        contact.el.releasePointerCapture(contact.id);
      }
      touchPet();
    }
    function cancelInput(){
      clearTap();
      finishPull(true);
      for(const view of views)view.resetHover();
      finishContact();
      refreshPet();
    }
    for(const el of [els.badge,els.stage]){
      el.addEventListener('pointerdown',startContact);
      el.addEventListener('lostpointercapture',e=>{
        if(press?.el===el && e.target===el)finishContact(e);
      });
      // 已通过 pointerup 处理过的点击不能再触发一次。
      el.addEventListener('click',e=>{
        e.stopPropagation();
        if(press || (window.PointerEvent && (e.detail || e.pointerType)))return;
        if(e.detail){
          // 仅提供 click 的内嵌浏览器也可以单击和双击。
          const second=pendingTap?.el===el;
          clearTap();
          tapPet({el,type:'click',second},e);
        }else if(el===els.badge){
          singleTap(el);
          if(root.classList.contains('jm-open'))petButton.focus();
        }else confirmPet(el,null);
      });
      el.addEventListener('dblclick',e=>{e.preventDefault();e.stopPropagation();});
    }
    for(const hit of [els.badge,els.stageDog]){
      hit.addEventListener('contextmenu',e=>e.preventDefault());
    }
    window.addEventListener('pointermove',moveContact,{capture:true,passive:true});
    window.addEventListener('pointerup',finishContact,true);
    window.addEventListener('pointercancel',finishContact,true);
    window.addEventListener('blur',cancelInput);
    window.addEventListener('pagehide',cancelInput);
    document.addEventListener('pointerdown',e=>{
      if(press && e.pointerId!==press.id)cancelInput();
      if(pendingTap && (!pendingTap.el.contains(e.target) || !e.isPrimary || e.button!==0)){
        clearTap();
        refreshPet();
      }
    },true);
    els.badge.addEventListener('keydown',e=>{
      if(press)return;
      if(e.key==='Enter'){
        e.preventDefault();
        clearTap();
        if(!e.repeat)confirmPet(els.badge,null);
      }else if(e.key==='ArrowDown'){
        e.preventDefault();
        clearTap();
        setPanelOpen(true);
        petButton.focus();
      }
    });
    document.addEventListener('click',e=>{
      if(!root.contains(e.target) && root.classList.contains('jm-open')){
        clearTap();
        setPanelOpen(false);
      }
    });
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape' && (press || pendingTap || root.classList.contains('jm-open'))){
        cancelInput();
        setPanelOpen(false);
      }
    });

    // 小狗本身继续区分单双击，独立按钮点一次即可，快速双点只记一次。
    let lastButtonTap=-Infinity;
    petButton.addEventListener('click',e=>{
      const now=performance.now();
      if(e.detail && now-lastButtonTap<pairMs)return;
      lastButtonTap=now;
      clearTap();
      confirmPet(petButton,null);
    });

    els.feedBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.act;
        if (act === 'kibble') handleFeed(0.2, '🥣', '0.2斤狗粮');
        if (act === 'chicken') handleFeed(0.5, '🍗', '0.5斤鸡胸');
        if (act === 'bone') handleFeed(1.0, '🦴', '1斤大肉骨');
      });
    });

    root.querySelector('.jm-title-wrap').addEventListener('click', () => {
      const newName = prompt('给你们的小鸡毛取个名字吧：', state.name);
      if (newName && newName.trim()) {
        state.name = Array.from(newName.trim()).slice(0, 10).join('');
        saveState(state);
        render(`汪！以后我就叫${state.name}啦~`);
      }
    });

    function resetPose(){
      clearTimeout(moodTimer);
      hand=null;
      strokeAt=-Infinity;
      mood='idle';
      lastSleepFlag=isSleeping();
    }

    els.toggleSleepBtn.addEventListener('click', () => {
      sleepTestToggle = !sleepTestToggle;
      resetPose();
      render(isSleeping() ? '已切到夜间睡眠预览（23:00-08:00自动生效）💤' : '已切回清醒状态，汪！');
    });

    function advanceUnfed(days) {
      if(state.digestingJin>0)return;
      const shift = days * DAY_MS;
      for (const field of ['lastFedAt', 'fullnessAt']) {
        if (Number.isFinite(state[field])) state[field] -= shift;
      }
      resetPose();
      syncStateWithClock(state);
      render('模拟 ' + days + ' 天没投喂，现在重 ' + formatKg(state.weight) + ' kg。');
    }
    root.querySelector('#jm-sim-starve').addEventListener('click', () => advanceUnfed(3));

    root.querySelector('#jm-reset').addEventListener('click', () => {
      const keptName = state.name;
      sleepTestToggle = false;
      const now = Date.now();
      state = { ...DEFAULT_STATE, name: keptName, lastVisit: now, lastFedAt: now, fullnessAt: now };
      resetPose();
      saveState(state);
      render('已恢复默认健康体型，重新开始养小鸡毛吧！');
    });

    function tickNutrition() {
      const now = Date.now();
      const due = (state.digestingJin > 0 && now >= state.digestEndTime)
        || now - state.lastFedAt >= DAY_MS * (state.chargedDays + 1)
        || (!state.digestingJin && now - state.fullnessAt >= FULLNESS_STEP);
      if (!due) {
        if (state.digestingJin > 0 && root.classList.contains('jm-open')) updateDigestUI();
        return;
      }
      const before = state.weight;
      const done = syncStateWithClock(state, now);
      if (isSleeping()) {
        render();
      } else if (done) {
        setTempMood('happy', 2500);
        triggerSquish();
        spawnFloat('✨');
        render('消化完成啦，现在重 ' + formatKg(state.weight) + ' kg～');
      } else if (before > state.weight) {
        render('肚子咕咕叫，瘦了 ' + formatKg(before - state.weight) + ' kg，给我吃点东西吧～');
      } else {
        render();
      }
    }
    function updateClock() {
      if(document.hidden)return;
      tickNutrition();
      const nowSleeping = isSleeping();
      if (nowSleeping !== lastSleepFlag) {
        lastSleepFlag = nowSleeping;
        render(nowSleeping ? '到晚上 11 点啦，小鸡毛晚安呼呼… 💤' : '早安！8 点起床啦，肚子有点饿~');
      }
    }
    setInterval(updateClock, 1000);
    document.addEventListener('visibilitychange', updateClock);
    window.addEventListener('pageshow', updateClock);


    window.addEventListener('storage', (event) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      state = loadState();
      if (!Number.isFinite(state.lastFedAt)) syncStateWithClock(state);
      tickNutrition();
      render();
    });

    if (initDigested && !isSleeping()) {
      render('吃的东西都消化完啦，现在重 ' + formatKg(state.weight) + ' kg～');
    } else {
      render();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
