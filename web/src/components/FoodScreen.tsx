import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, Camera, CheckCircle2, NotebookPen, ScanLine, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useSessionDraft } from '../lib/useSessionDraft'

type FoodRecord={name:string;source:string;source_id?:string|null;source_url?:string|null;retrieved_at?:string;data_version?:string|null;nutrients?:Record<string,number|null>;ingredients_known?:boolean;allergens_known?:boolean;ingredients?:string[];allergens?:string[]}
type Assessment={record:FoodRecord;status:string;reasons?:string[];unknown_fields?:string[]}
type Result={assessments?:Assessment[];failures?:Record<string,string>;conflicts?:unknown[];personalized?:boolean}
type VisionResult={personalized?:boolean;model?:string;image_kind?:string;brand?:string|null;notes?:string;suggested_query?:string;assessment:Assessment;usage?:{input_tokens?:number|null;output_tokens?:number|null}}

const sources:Record<string,string>={
  open_food_facts:'Open Food Facts 包装食品库',
  china_cdc_food_composition:'中国疾控中心食物成分表',
  usda_fooddata_central:'USDA 基础食品营养库',
  vision_image_extract:'图片识别提取',
}
const imageKindLabels:Record<string,string>={
  packaged_label:'包装 / 营养标签',
  dish_photo:'菜品实拍',
  menu:'菜单图片',
  unknown:'图片内容',
}
const fieldLabels:Record<string,string>={ingredients:'配料',allergens:'过敏原',allergies:'过敏信息',price:'价格',nutrients:'营养数据'}
const commonFoods = ['燕麦','鸡蛋','牛奶','鸡胸肉','米饭','西兰花','花生']

function safeLink(value?:string|null) {
  try{const url=new URL(value??'');return ['https:','http:'].includes(url.protocol)?url.href:null}catch{return null}
}

function cleanIngredientQuery(value: string) {
  return value.replace(/[（(][^）)]*[）)]/g, '').trim() || value.trim()
}

async function prepareImageDataUrl(file: File): Promise<string> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp']
  if (file.type && !allowed.includes(file.type)) {
    throw new Error('仅支持 JPG、PNG 或 WebP 格式的图片。')
  }
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('图片读取失败'))
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('图片解码失败'))
      el.src = rawDataUrl
    })
    const maxEdge = 1280
    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1))
    if (scale === 1 && file.size <= 1_200_000 && allowed.includes(file.type)) return rawDataUrl
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.width * scale))
    canvas.height = Math.max(1, Math.round(img.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return rawDataUrl
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.86)
  } catch {
    throw new Error('图片无法解码，请换一张 JPG、PNG 或 WebP 图片。')
  }
}

function Nutrients({record}:{record:FoodRecord}) {
  const values=record.nutrients??{}
  const known=(suffix:string)=>Object.entries(values).some(([key,value])=>key.endsWith(suffix)&&typeof value==='number'&&Number.isFinite(value))
  const basis=!known('_100g')&&known('_100ml')?'100ml':'100g'
  const pick=(keys:string[])=>{
    const key=keys.find(k=>typeof values[k]==='number'&&Number.isFinite(values[k]))
    return key!=null?Number(values[key]):null
  }
  const kcal=pick([`energy-kcal_${basis}`,`energy_kcal_${basis}`])
  const protein=pick([`proteins_${basis}`,`protein_g_${basis}`])
  const fat=pick([`fat_${basis}`,`fat_g_${basis}`])
  const carbs=pick([`carbohydrates_${basis}`,`carbohydrates_g_${basis}`])
  if(kcal==null&&protein==null&&fat==null&&carbs==null) return null
  const macroKnown=(protein??0)+(fat??0)+(carbs??0)
  return <div className="kcal-box">
    <div>
      <span className="big">{kcal!=null?kcal:'未知'}{kcal!=null&&<small>千卡</small>}</span>
      <p className="sub">每 {basis==='100ml'?'100 毫升':'100 克'}参考</p>
    </div>
    <div>
      {macroKnown > 0 && <div className="macro-bar" aria-label="蛋白质、脂肪与碳水比例">
        <i style={{flex:Math.max(4,Math.round((protein??0)/macroKnown*100)),background:'#2F8A5E'}}/>
        <i style={{flex:Math.max(4,Math.round((fat??0)/macroKnown*100)),background:'#F2B23A'}}/>
        <i style={{flex:Math.max(4,Math.round((carbs??0)/macroKnown*100)),background:'#6D4C9A'}}/>
      </div>}
      <div className="macro-legend">
        <div><b>{protein!=null?`${protein} g`:'未知'}</b><i className="dot" style={{background:'#2F8A5E',marginRight:5}}/>蛋白质</div>
        <div><b>{fat!=null?`${fat} g`:'未知'}</b><i className="dot" style={{background:'#F2B23A',marginRight:5}}/>脂肪</div>
        <div><b>{carbs!=null?`${carbs} g`:'未知'}</b><i className="dot" style={{background:'#6D4C9A',marginRight:5}}/>碳水</div>
      </div>
    </div>
  </div>
}

function FoodResultPanel({
  item, personalized, onEditProfile, onLogFood, onPickIngredient, extraNote, extraMeta, busy,
}:{
  item:Assessment; personalized:boolean; onEditProfile:()=>void; onLogFood?:(name:string)=>void;
  onPickIngredient?:(term:string)=>void; extraNote?:string; extraMeta?:string; busy?:boolean
}) {
  const {record}=item, link=safeLink(record.source_url)
  const timestamp=record.retrieved_at?new Date(record.retrieved_at):null
  const isVision=record.source==='vision_image_extract'
  const statusText = !personalized ? '参考资料' : item.status==='safe' ? '未见冲突' : item.status==='blocked' ? '过敏/忌口冲突' : '需核对'
  const stripCls = personalized && item.status==='blocked' ? '' : personalized && item.status==='safe' ? 'safe' : 'warn'
  const badgeCls = personalized && item.status==='blocked' ? 'bad' : personalized && item.status==='safe' ? 'ok' : 'plan'
  const alertTitle = personalized
    ? item.status==='blocked'
      ? '命中你的过敏原或硬忌口'
      : isVision
        ? '图片识别结果仅供参考，请对照实物或包装'
        : item.unknown_fields?.length
          ? `缺少${item.unknown_fields.map(field=>fieldLabels[field]??field).join('、')}信息`
          : '未见你的过敏原或忌口食材'
    : '尚未填写过敏史，仅展示营养参考资料'
  const alertBody = personalized
    ? item.status==='blocked'
      ? '已按你的过敏/忌口清单拦截，建议避开或更换其他食物。'
      : isVision
        ? '视觉识别不能替代包装上的过敏原声明，食用前请核对配料表。'
        : item.unknown_fields?.length
          ? '来源未提供完整配料或过敏原标注，请结合实物包装核对后再决定。'
          : '已核对当前资料中的配料与过敏原字段。'
    : '填写过敏与忌口后，查食物和拍照识图都会自动帮你核对冲突。'

  return <article className="panel" style={{ padding: '26px 28px', marginBottom: 16 }}>
    <div className="result-head">
      <div>
        <h2>{record.name}</h2>
        <p className="sub">{extraMeta || (sources[record.source] ?? record.source)}</p>
      </div>
      <span className={`tag ${badgeCls}`}>
        {badgeCls==='bad'?<AlertTriangle size={15}/>:<ShieldCheck size={15}/>}
        {statusText}
      </span>
    </div>

    <div className={`alert-strip ${stripCls}`}>
      <span className="ic">{stripCls==='safe'?<CheckCircle2 size={20}/>:<AlertTriangle size={20}/>}</span>
      <div>
        <strong>{alertTitle}</strong>
        <span>{extraNote || alertBody}</span>
      </div>
    </div>

    <Nutrients record={record}/>

    {(!!record.allergens?.length || !!record.ingredients?.length) && <div style={{ marginTop: 18 }}>
      {!!record.allergens?.length && <p style={{ fontSize: 14.5, marginBottom: 8 }}><strong>可能含过敏原：</strong>{record.allergens.join('、')}</p>}
      {!!record.ingredients?.length && <>
        <h3 style={{ fontSize: 15.5, marginTop: 10 }}>识别到的食材，点一下查每 100g 营养</h3>
        <div className="ing-chips">
          {record.ingredients.slice(0, 12).map(ing => {
            const term = cleanIngredientQuery(ing)
            return <button key={ing} type="button" disabled={busy} onClick={() => onPickIngredient?.(term)}>{ing}</button>
          })}
        </div>
      </>}
    </div>}

    <div className="button-row" style={{ marginTop: 22 }}>
      {onLogFood && item.status!=='blocked' && <button type="button" className="primary-action" onClick={()=>onLogFood(record.name)}><NotebookPen size={17}/>记下这餐</button>}
      <button type="button" className="secondary" onClick={onEditProfile}>
        {(!personalized || item.reasons?.includes('hard_constraints_unknown')) ? '补充过敏和忌口' : '修改过敏清单'}
      </button>
    </div>

    <details style={{ marginTop: 16 }}>
      <summary>查看数据来源与核对详情</summary>
      <div style={{ display: 'grid', gap: 4, fontSize: 13.5, color: 'var(--muted)', paddingTop: 6 }}>
        <p>数据来源：{sources[record.source]??record.source}</p>
        {record.source_id&&<p>来源编号：{record.source_id}</p>}
        {record.data_version&&<p>数据版本：{record.data_version}</p>}
        {timestamp&&!Number.isNaN(timestamp.getTime())&&<p>读取时间：<time dateTime={record.retrieved_at}>{timestamp.toLocaleString('zh-CN')}</time></p>}
        <p>配料完整度：{record.ingredients_known?'来源有提供':'未提供完整配料，需核对包装'}</p>
        <p>过敏原标注：{record.allergens_known?'来源有提供':'未标注，需核对包装'}</p>
        {link&&<a href={link} target="_blank" rel="noreferrer" style={{ color: 'var(--leaf)', fontWeight: 600 }}>查看原文 ↗</a>}
      </div>
    </details>
  </article>
}

export function FoodScreen({userId,profileVersion,onEditProfile,onLogFood}:{userId:string;profileVersion:number;onEditProfile:()=>void;onLogFood?:(name:string)=>void}) {
  const [query,setQuery]=useSessionDraft(`${userId}:food-query`,'')
  const [result,setResult]=useSessionDraft<{term:string;data:Result}|null>(`${userId}:food-result:${profileVersion}`,null)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [searched,setSearched]=useState('')
  const generation=useRef(0)
  const composing=useRef(false)

  const [visionConfigured,setVisionConfigured]=useState<boolean|null>(null)
  const [visionModel,setVisionModel]=useState<string|null>(null)
  const [imageDataUrl,setImageDataUrl]=useState('')
  const [imageFileName,setImageFileName]=useState('')
  const [imageHint,setImageHint]=useState('')
  const [imageConsent,setImageConsent]=useState(false)
  const [visionBusy,setVisionBusy]=useState(false)
  const [visionError,setVisionError]=useState('')
  const [visionResult,setVisionResult]=useState<VisionResult|null>(null)
  const fileInputRef=useRef<HTMLInputElement>(null)
  const imageGeneration=useRef(0)

  useEffect(()=>{
    let active=true
    api.status().then(status=>{
      if(!active)return
      setVisionConfigured(Boolean(status.vision_configured))
      setVisionModel(status.vision_model??null)
    }).catch(()=>{})
    return ()=>{active=false;generation.current+=1;imageGeneration.current+=1}
  },[])

  async function search(value=query) {
    const term=value.trim()
    if(busy||!term)return
    setResult(null);setError('')
    if(term.length>120){setError('请输入 1 至 120 个字符的食物名称或品牌。');return}
    const current=++generation.current;setBusy(true);setSearched(term)
    try{const data=await api.foodSearch(userId,term);if(current===generation.current)setResult({term,data})}
    catch(e){if(current===generation.current)setError(e instanceof Error?e.message:'资料查询暂时不可用')}
    finally{if(current===generation.current)setBusy(false)}
  }

  async function handleFileSelect(file: File | null) {
    const current=++imageGeneration.current
    setVisionError(''); setVisionResult(null); setImageConsent(false)
    setImageDataUrl(''); setImageFileName('')
    if (!file) return
    try {
      const prepared = await prepareImageDataUrl(file)
      if(current!==imageGeneration.current)return
      setImageDataUrl(prepared); setImageFileName(file.name)
    } catch (e) {
      if(current!==imageGeneration.current)return
      setVisionError(e instanceof Error ? e.message : '无法读取该图片，请换一张 JPG/PNG/WebP 图片。')
    }
  }

  async function runVision() {
    if (visionBusy || !imageDataUrl) return
    if (!imageConsent) { setVisionError('请先勾选同意发送图片识别。'); return }
    setVisionBusy(true); setVisionError(''); setVisionResult(null)
    try {
      const parsed = await api.foodParseImage({
        user_id: userId, image_data_url: imageDataUrl, hint: imageHint.trim(), consent_confirmed: true,
      }) as VisionResult
      setVisionResult(parsed)
    } catch (e) {
      setVisionError(e instanceof Error ? e.message : '图片识别暂时不可用，请改用上方文字搜索。')
    } finally { setVisionBusy(false) }
  }

  function clearImage() {
    imageGeneration.current+=1
    setImageDataUrl(''); setImageFileName(''); setImageHint(''); setImageConsent(false); setVisionError(''); setVisionResult(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const data=result?.data, hasFailures=Boolean(data?.failures&&Object.keys(data.failures).length)

  return <div className="workspace"><section className="workspace-main">
    <div className="ws-topbar">
      <div><p className="ws-sub">查营养，也查过敏原</p><h1>这个能吃吗？</h1></div>
    </div>

    <div className="food-layout">
      {/* 左栏：搜索 + 拍照上传 + 常见食物 */}
      <div>
        <form className="search-big" onSubmit={e=>{e.preventDefault();if(!composing.current)void search()}}>
          <ScanLine size={20} style={{ color: 'var(--muted)', flex: 'none' }} />
          <input aria-label="搜索食品" maxLength={120} value={query}
            onCompositionStart={()=>{composing.current=true}} onCompositionEnd={()=>{composing.current=false}}
            onChange={e=>setQuery(e.target.value)} placeholder="搜食物，如燕麦、鸡胸肉"/>
          <button type="submit" className="primary-action" disabled={busy||!query.trim()}>{busy?'查询中…':'查询'}</button>
        </form>

        {visionConfigured !== null && <div className="drop-card" aria-label="上传图片识别食品">
          <div className="between">
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 16 }}>
              <Camera size={18} style={{ color: 'var(--leaf)' }}/>拍照识别
            </strong>
            <span className={`tag ${visionConfigured ? 'ok' : 'plan'}`} title={visionModel ? `当前视觉模型：${visionModel}` : undefined}>
              {visionConfigured ? '识图已就绪' : '未配置密钥'}
            </span>
          </div>
          {visionConfigured ? <>
            {imageDataUrl && <img src={imageDataUrl} alt="待识别食品图片预览" />}
            <p style={{ fontSize: 13.5 }}>上传食品包装、营养表或菜品实拍，不保存原图。</p>
            <div className="row">
              <label className="vision-file-picker">
                <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" disabled={visionBusy} onChange={e=>void handleFileSelect(e.target.files?.[0]??null)} />
                <span>{imageFileName ? `已选：${imageFileName}` : '选择图片'}</span>
              </label>
              {imageDataUrl && <button type="button" className="plain-btn" disabled={visionBusy} onClick={clearImage}>重选</button>}
            </div>
            {imageDataUrl && <>
              <input value={imageHint} maxLength={160} onChange={e=>setImageHint(e.target.value)} placeholder="补充一句（可选），如：零食配料表、外卖午餐" />
              <label className="vision-consent">
                <input type="checkbox" checked={imageConsent} onChange={e=>setImageConsent(e.target.checked)} />
                <span>同意发送此图用于识图（不留存原图，结果需人工核对）</span>
              </label>
              <button type="button" className="primary-action" disabled={visionBusy||!imageConsent} onClick={()=>void runVision()}>
                {visionBusy?'正在识图…':'开始识图'}
              </button>
            </>}
            {visionBusy && <p className="busy-note" role="status"><span className="spinner"/>正在识别图片，一般需要 5–20 秒…</p>}
            {visionError && <p className="error" role="alert">{visionError}</p>}
          </> : <p style={{ fontSize: 13.5 }}>未配置视觉模型密钥，可直接使用上方文字搜索 40 条内置 USDA 食品库。</p>}
        </div>}

        <p style={{ fontSize: 14.5, color: 'var(--muted)', marginTop: 18 }}>常查的食物（点击直接核对）</p>
        <div className="common-foods">
          {commonFoods.map(term => (
            <button key={term} type="button" className={result?.term === term ? 'active' : ''}
              onClick={()=>{setQuery(term);void search(term)}}>{term}</button>
          ))}
        </div>
      </div>

      {/* 右栏：核对结果面板 */}
      <div>
        {busy && <div className="panel"><p className="busy-note" role="status"><span className="spinner"/>正在查询“{searched}”…</p></div>}
        {error && <div className="panel"><p className="error" role="alert">{error}</p><button onClick={()=>void search()} disabled={busy}>重试</button></div>}

        {visionResult && <FoodResultPanel
          item={visionResult.assessment}
          personalized={Boolean(visionResult.personalized)}
          extraMeta={`${imageKindLabels[visionResult.image_kind ?? 'unknown'] ?? '图片内容'}${visionResult.brand ? ` · ${visionResult.brand}` : ''} · 图片识别结果`}
          extraNote={visionResult.notes}
          onEditProfile={onEditProfile}
          onLogFood={onLogFood}
          onPickIngredient={term => { setQuery(term); void search(term) }}
          busy={busy}
        />}

        {data && <>
          {hasFailures && <div className="notice" role="status">部分在线数据源暂不可用，以下展示已获取到的资料。</div>}
          {!!data.conflicts?.length && <div className="notice">不同来源对同名食品的标注有差异，请以实物包装为准。</div>}
          {data.assessments?.length ? data.assessments.map((item, idx) => (
            <FoodResultPanel
              key={`${item.record.source}-${item.record.source_id}-${idx}`}
              item={item}
              personalized={Boolean(data.personalized)}
              onEditProfile={onEditProfile}
              onLogFood={onLogFood}
              onPickIngredient={term => { setQuery(term); void search(term) }}
              busy={busy}
            />
          )) : <div className="panel"><p>暂未查到“{result?.term}”的匹配记录，可以换个常见食物名称试试。</p></div>}
        </>}

        {!busy && !error && !data && !visionResult && <div className="panel" style={{ padding: '28px 30px' }}>
          <h2>搜索食物或上传照片开始核对</h2>
          <p className="sub" style={{ marginTop: 6 }}>内置 40 条经 USDA FoodData Central 核验的基础食品资料，支持无档案查询；若已填写过敏原与忌口，会自动标出冲突与待核对字段。</p>
          <div className="quick-food-grid">
            {[
              { name: '燕麦', desc: '全谷物主食 · 高膳食纤维，适合早餐搭配' },
              { name: '鸡胸肉', desc: '高蛋白低脂 · 常见减脂/日常主蛋白' },
              { name: '鸡蛋', desc: '蛋白脂肪均衡 · 蛋类过敏自动校验' },
              { name: '花生', desc: '常见强过敏原 · 快速验证硬约束拦截' },
            ].map(item => (
              <button key={item.name} type="button" className="quick-food-card" onClick={()=>{setQuery(item.name);void search(item.name)}}>
                <strong>{item.name} ↗</strong>
                <span>{item.desc}</span>
              </button>
            ))}
          </div>
        </div>}
      </div>
    </div>
  </section></div>
}
