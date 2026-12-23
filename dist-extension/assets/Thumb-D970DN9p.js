import{D as h,K as x,bs as g,w as v,bw as y}from"./mount-DQzRNc2B.js";import{r as u,j as f}from"./floating-ui.react-dom-Dy_XxaiW.js";import{I as T,d as w}from"./sounds-ee77KapU.js";import{k as c,a as j,m as I,i as M,M as S,p as E}from"./thumb-YTjm7bgv.js";/**
 * @license lucide-react v0.468.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const R=h("Folder",[["path",{d:"M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z",key:"1kt360"}]]);/**
 * @license lucide-react v0.468.0 - ISC
 *
 * This source code is licensed under the ISC license.
 * See the LICENSE file in the root directory of this source tree.
 */const z=h("Send",[["path",{d:"M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z",key:"1ffxy3"}],["path",{d:"m21.854 2.147-10.94 10.939",key:"12cjpa"}]]);function B({picture:e,icon:s,className:n}){const i=u.useRef(null),b=x(),a=b?null:(e==null?void 0:e.id)??null,[r,d]=u.useState({id:null,looked:!1}),l=a===null?null:r.id===a&&r.src!==void 0?r.src:c(a);return g(a!==null&&l===void 0&&!(r.id===a&&r.looked)),u.useEffect(()=>{if(a===null||c(a)!==void 0)return;let o=!0,t;return j(a).then(m=>{o&&(d({id:a,src:m,looked:!0}),!(m!==void 0||!i.current)&&(t=new IntersectionObserver(([p])=>{p.isIntersecting&&(t==null||t.disconnect(),I(a,e.read,()=>o).then(k=>{o&&d({id:a,src:k,looked:!0})},()=>{}))},{rootMargin:"200px"}),t.observe(i.current)))}),()=>{o=!1,t==null||t.disconnect()}},[a]),f.jsx("span",{ref:i,className:v("thumb",n),"aria-hidden":"true",children:l?f.jsx("img",{src:l,alt:"",draggable:!1}):s})}function H(e){const s=e==null?void 0:e.file;return!e||!s||e.format!=="file"||!M(s.name,s.mime)||s.size>S?null:{id:`doc:${e.id}:${e.updatedAt}`,read:async()=>{var n;return new Blob([T(((n=await w.files.get(e.id))==null?void 0:n.data)??await y(e))],{type:E(s.name,s.mime)})}}}export{R as F,z as S,B as T,H as d};
