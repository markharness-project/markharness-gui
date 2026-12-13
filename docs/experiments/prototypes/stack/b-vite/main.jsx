import { useEffect, useState } from 'react'; import { createRoot } from 'react-dom/client';
function App(){ const [d,setD]=useState('loading'); useEffect(()=>{fetch('/api/status').then(r=>r.json()).then(j=>setD(JSON.stringify(j)))},[]); return <div id="o">{d}</div>; }
createRoot(document.getElementById('root')).render(<App/>);
