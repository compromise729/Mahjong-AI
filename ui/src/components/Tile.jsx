import { memo } from 'react';
import { tileName } from '../game/state.js';

// Bundle the original artwork so a first draw never needs a separate request.
const faces = import.meta.glob('../../../assets/tiles/{wan,tiao,tong}-[1-9].svg', {
  query:'?raw', import:'default', eager:true,
});
const faceSources = Object.fromEntries(Object.entries(faces).map(([path, svg]) => {
  const tile = path.split('/').pop().replace('.svg','');
  return [tile, `data:image/svg+xml,${encodeURIComponent(svg)}`];
}));

function markFaceReady(event) {
  event.currentTarget.dataset.ready = 'true';
}

export const Tile=memo(function Tile({ tile, back=false, standing=false, flat=false, selected=false, onClick, className='', disabled=false, label, stackOrder }) {
  const name=back?'未公开的牌':tileName(tile);
  const image=<img key={tile} data-tile={back?'back':tile} src={back?'/tiles/back.svg':faceSources[tile]}
    onLoad={standing ? markFaceReady : undefined}
    decoding="sync" alt={onClick?'':name} draggable="false" />;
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
