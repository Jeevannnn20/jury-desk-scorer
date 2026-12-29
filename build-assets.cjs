const fs=require('fs')
const icons='chef-hat layout-dashboard inbox list-ordered settings-2 settings cloud-upload upload download arrow-right arrow-up-right arrow-left search filter chevron-down chevron-up chevron-right chevron-left arrow-down-up arrow-down arrow-up circle-check clock flag triangle-alert list-filter globe film video file-video file-text file-spreadsheet clipboard-list play pause rotate-cw refresh-cw check x loader-circle scan-line chart-no-axes-column sparkles flask-conical circle-help info circle-alert file-up lock key-round eye eye-off folder-open files archive box chart-column sliders-horizontal activity mouse-pointer-2 panels-top-left shield-check external-link trash-2 log-out list-checks menu copy circle-play'.split(' ')
const data={}
for(const i of icons)data[i]=fs.readFileSync('node_modules/lucide-static/icons/'+i+'.svg','utf8').replace(/<!--[\s\S]+?-->/g,'').trim()
fs.writeFileSync('public/icons.js','window.icons='+JSON.stringify(data))
fs.copyFileSync('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2','public/inter.woff2')
for(const [s,t] of [['lucide-static','Lucide'],['@fontsource-variable/inter','Inter']])fs.copyFileSync('node_modules/'+s+'/LICENSE','public/'+t+'-LICENSE')
