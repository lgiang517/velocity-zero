import {t} from './i18n.js';
import {paceNote} from './pace-notes.js';
import {drawRadar} from './route-radar.js';

const $=id=>document.getElementById(id);
const arrows={
 bend:'M12 41V29Q12 21 19 16L36 6M22 5L36 6L34 20',
 sharp:'M9 41V23Q9 13 19 13H40M29 3L40 13L29 23',
 hairpin:'M8 42V19A14 14 0 0 1 36 19V37M26 27L36 37L46 27'
};
const name={bend:['EASY L','EASY R'],sharp:['LEFT','RIGHT'],hairpin:['HAIRPIN L','HAIRPIN R']};

export function drawGuidance({track,bends,player,opponents,traffic,finishS,wet,active,challenge,enabled}){
 const pace=active&&enabled?paceNote({bends,length:track.length,s:player.s,speed:player.u,wet,config:player.config,finishS}):null;
 const box=$('pace');
 box.hidden=!pace;
 if(pace){
  const right=pace.direction==='right';
  box.classList.toggle('braking',pace.brake);
  box.classList.toggle('left',!right);
  $('turn-arrow').setAttribute('d',arrows[pace.severity]);
  $('turn-name').textContent=t(name[pace.severity][+right]);
  $('turn-dist').textContent=pace.inCorner?t('APEX'):Math.ceil(pace.distance/5)*5+' M';
  $('target-speed').textContent=pace.targetKmh;
  $('pace-label').textContent=t(pace.brake?'BRAKE NOW':'TARGET');
  const next=pace.next;
  $('next-turn').hidden=!next;
  if(next)$('next-turn').textContent=t('THEN')+' '+(next.direction==='right'?'↱':'↰')+' '+next.targetKmh;
 }
 const boost=active&&player.boost;
 $('hud').classList.toggle('boosting',boost);
 $('streak').hidden=!active||!challenge.streak;
 if(challenge.streak)$('streak').textContent=t('CLEAN STREAK')+'  ×'+challenge.streak;
 drawRadar($('minimap'),track,player,opponents,traffic,finishS,pace);
 return pace;
}
