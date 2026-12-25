import { memo } from 'react';
import { tileName } from '../game/state.js';

export const Tile=memo(function Tile({ tile, back=false, standing=false, flat=false, selected=false, onClick, className='', disabled=false, label, stackOrder }) {
  const name=back?'未公开的牌':tileName(tile);
  const revision=!back?(tile==='tiao-1'?'centered-long-tail-bird-v7':/^wan-[1-9]$/.test(tile)?'rounded-lower-crests-wan-v33':/^tong-[1-9]$/.test(tile)?'correct-ring-count-v19':/^tiao-[78]$/.test(tile)?'aligned-rounded-bamboo-v12':tile==='tiao-9'?'hollow-wave-nine-v11':/^tiao-[2-6]$/.test(tile)?'hollow-wave-bamboo-v10':null):null;
  const image=<img src={`/tiles/${back?'back':tile}.svg${revision?`?v=${revision}`:''}`} alt={onClick?'':name} draggable="false" />;
  const body=standing&&back
    ? <span className="tile-standing-shell" aria-hidden="true"/>
    : flat&&back ? null : image;
  const classes=`tile ${back?'tile-back':''} ${standing?'tile-standing':''} ${flat?'tile-flat':''} ${selected?'is-selected':''} ${className}`;
  return onClick
    ? <button type="button" className={classes} onClick={onClick} disabled={disabled} aria-label={label??name} aria-pressed={selected}>{body}</button>
    : <span className={classes} style={stackOrder===undefined?undefined:{zIndex:stackOrder}} role="img" aria-label={label??name}>{body}</span>;
});

export function TilePicker({ value, onSelect, disabledTiles=[] }) {
  return <div className="tile-picker" aria-label="选择牌面">
    {['wan','tiao','tong'].map((suit,row)=><div className={`picker-row suit-${suit}`} key={suit}>
      <span className="suit-label">{['万','条','筒'][row]}</span>
      {Array.from({length:9},(_,i)=>`${suit}-${i+1}`).map(tile=><Tile key={tile} tile={tile} selected={value===tile} onClick={()=>onSelect(tile)} disabled={disabledTiles.includes(tile)} />)}
    </div>)}
  </div>;
}
