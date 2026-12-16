// Small route-specific diagrams. Pure SVG, no images or external requests.
const nodes = [[21,77],[46,44],[75,85],[91,27],[136,65],[132,115],[179,25],[217,72],[222,126],[267,35],[292,94]];
const edges = [[0,1],[0,2],[1,2],[1,3],[2,4],[2,5],[2,3],[3,4],[3,6],[4,5],[4,6],[4,7],[5,7],[5,8],[6,7],[6,9],[7,8],[7,9],[8,10],[9,10],[7,10]];
const steps = Array.from({length: 12}, (_, i) => i);

export function Instrument({ kind }) {
  return (
    <svg className="q-instrument" viewBox="0 0 320 152" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round">
      <g stroke="#484744">
        {steps.map(i => <path key={i} d={`M${18+25*i} 11v4m0 121v4`}/>)}
        <path d="M5 10h10M10 5v10M305 10h10M310 5v10M5 141h10m-5-5v10M305 141h10m-5-5v10"/>
      </g>
      {kind==="nodes" && <>
        {edges.map(([a,b],i) =>
          <path key={i} stroke={i%3===0?"#716359":"currentColor"} d={`M${nodes[a]}L${nodes[b]}`}/>)}
        {nodes.map(([cx,cy],i) =>
          <circle key={i} cx={cx} cy={cy} r={i===4||i===7?8:4} fill={i===7?"currentColor":"#111"}/>)}
      </>}
      {kind==="vault" && <>
        {steps.map(i =>
          <rect key={i} x="101" y="24" width="94" height="104" rx="31"
            stroke={i===11?"#ffc195":"currentColor"} opacity={.17+i*.072}
            transform={`translate(${i*4.8-20} 0) rotate(${(i-11)*4} 148 76)`}/>)}
        <g transform="translate(181 76)">
          <circle r="35" fill="#0c0c0c"/>
          {steps.map(i=><path key={i} d="M0 -27v6" transform={`rotate(${i*30})`}/>)}
          <circle r="13"/><path d="M0 0L18 -16" strokeWidth="3" stroke="#ffe0bf"/>
        </g>
        <path d="M14 76h56m178 0h60" strokeDasharray="2 5"/>
      </>}
      {kind==="proof" && steps.map(i=>{
        const x=52+(i%4)*56+Math.floor(i/4)*31, y=41+(i%4)*8+Math.floor(i/4)*24;
        return <g key={i} transform={`translate(${x} ${y})`} stroke={i===6?"#ffd0a1":"currentColor"}>
          <path d="M0-15 24-5 0 5-24-5Z" fill={i===6?"#ff702e":"#2e190e"}/>
          <path d="M-24-5V10L0 21 24 10V-5L0 5Z M0 5V21" fill="#12100e"/>
        </g>;
      })}
      {kind==="stack" && <>
        {[0,1,2,3].map(i=><g key={i} transform={`translate(0 ${-i*19})`}>
          <path d="M74 105l86 -28 86 28 -86 28Z" fill="#17100c"/>
          <path d="M74 105v6l86 28 86-28v-6m-86 28v6" fill="#1e130d"/>
        </g>)}
        <path d="M128 44l32 11 32-11m-32 10V12" stroke="#ffc794" strokeWidth="3"/>
      </>}
      {kind==="chain" && steps.map(i=>
        <rect key={i} x={24+i*17} y="47" width="86" height="58" rx="22"
          transform={`rotate(${30*Math.cos(i*.55)} ${67+i*17} 76)`}
          stroke={i%4===0?"#ffd1a4":"currentColor"}/>)}
    </svg>
  );
}
