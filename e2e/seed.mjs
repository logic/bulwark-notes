import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const S='http://localhost:18025', auth='Basic '+Buffer.from('alice@example.org:test-pass-123').toString('base64');
const D=S+'/dav/file/alice%40example.org/';
const f=(m,p,body,h={})=>fetch(D+p.split('/').map(encodeURIComponent).join('/'),{method:m,body,headers:{authorization:auth,...h}});
const jmap=async(calls)=>{const s=await (await fetch(S+'/.well-known/jmap',{headers:{authorization:auth}})).json();const acc=Object.values(s.primaryAccounts)[0];
 return (await (await fetch(S+'/jmap/',{method:'POST',headers:{authorization:auth,'content-type':'application/json'},body:JSON.stringify({using:['urn:ietf:params:jmap:core','urn:ietf:params:jmap:filenode'],methodCalls:calls.map(([n,a],i)=>[n,{accountId:acc,...a},String(i)])})})).json())};
const b=await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});const pg=await b.newPage({viewport:{width:900,height:420}});
await pg.setContent(`<body style="margin:0;font:18px sans-serif"><svg width=900 height=420><rect width=900 height=420 fill="#f7f3ea"/>
<g fill="#fff" stroke="#38506b" stroke-width="3"><rect x=40 y=60 width=240 height=300 /><rect x=330 y=60 width=240 height=130 /><rect x=330 y=230 width=240 height=130 /><rect x=620 y=60 width=240 height=300 /></g>
<g fill="#7aa95c"><circle cx=100 cy=130 r=24 /><circle cx=160 cy=130 r=24 /><circle cx=220 cy=130 r=24 /><circle cx=100 cy=200 r=24 /><circle cx=160 cy=200 r=24 /><circle cx=220 cy=200 r=24 /></g>
<g fill="#d9713f"><circle cx=390 cy=110 r=18 /><circle cx=450 cy=110 r=18 /><circle cx=510 cy=110 r=18 /></g><g fill="#8c5fa8"><circle cx=390 cy=280 r=16 /><circle cx=450 cy=280 r=16 /><circle cx=510 cy=280 r=16 /></g>
<g fill="#38506b"><text x=110 y=320>Tomatoes</text><text x=400 y=172>Peppers</text><text x=395 y=342>Eggplant</text><text x=665 y=220>Squash and beans</text></g></svg>`);
const png=await pg.screenshot();await b.close();
await f('DELETE','Notes/');await f('DELETE','.Trash/');
const day=864e5,now=Date.now();
const N={
'Garden plan.md':[0.05*day,`# Garden plan

Beds for **next spring**, measured in *October*. The south bed gets the most sun.

![Bed layout](.attachments.4711/Bed%20layout.png)

## To do

- [x] Measure the beds
- [x] Order compost
- [ ] Start the tomatoes indoors in February
    - [ ] San Marzano
    - [ ] Sungold
- [ ] Fix the drip line

> Rotate: no tomatoes where the peppers were.

See [the seed list](https://example.org/seeds).
`],
'Shopping.md':[0.2*day,'- [ ] Coffee\n- [x] Flour\n- [ ] Olive oil\n'],
'Recipes/Sourdough.md':[1.1*day,'# Sourdough\n\n1. Feed the starter\n2. Mix 500 g flour, 375 g water\n3. Rest 45 minutes, then 10 g salt\n'],
'Recipes/Baking/Shortbread.md':[3*day,'Butter, sugar, flour: 2 to 1 to 3.\n'],
'Computers/Nextcloud flavour.md':[9*day,`---
tags: [test, markdown]
---

# Nextcloud flavour

Text from the *rich* editor: **bold**, __underline__, ==marked== and ~~struck~~.
A single line break stays a line break.

::: info
A callout, as Nextcloud Text writes it.
:::

::: warn
And a warning.
:::

<details>
<summary>More about this</summary>

Hidden until opened, with **formatting** inside.

</details>

| Board | Memory | Role |
|-------|-------:|------|
| Large | 16 GB  | worker<br>storage |
| Small | 8 GB   | worker |

Also a footnote[^1], a link to [[Garden plan]], and \`code\`.

\`\`\`bash
systemctl status
\`\`\`

[^1]: Kept at the end.
`],
'Computers/Backups/Restore steps.md':[25*day,'# Restore steps\n\nPractise twice a year.\n'],
'Travel/Lisbon.md':[70*day,'# Lisbon\n\nTram 28 early in the morning.\n'],
'Travel/Packing list.md':[400*day,'- [ ] Charger\n- [ ] Passport\n'],
'Old idea.txt':[900*day,'plain text note\r\nwith Windows line ends\r\n'],
};
for(const d of ['Notes','Notes/Recipes','Notes/Recipes/Baking','Notes/Computers','Notes/Computers/Backups','Notes/Travel','Notes/.attachments.4711'])console.log(d,(await f('MKCOL',d)).status);
await f('PUT','Notes/.attachments.4711/Bed layout.png',png,{'content-type':'image/png'});
await f('PUT','Notes/.notes.json','{\n  "favorites": [\n    "Garden plan.md"\n  ]\n}\n',{'content-type':'application/json'});
for(const [p,[,t]] of Object.entries(N))await f('PUT','Notes/'+p,t,{'content-type':'text/markdown'});
const got=await jmap([['FileNode/get',{ids:null}]]);const list=got.methodResponses[0][1].list;
const update={};for(const [p,[age]] of Object.entries(N)){const n=list.find(x=>x.name===p.split('/').pop());update[n.id]={modified:new Date(now-age).toISOString().replace(/\.\d+Z/,'Z')}}
console.log(JSON.stringify((await jmap([['FileNode/set',{update}]])).methodResponses[0][1]).slice(0,300));
