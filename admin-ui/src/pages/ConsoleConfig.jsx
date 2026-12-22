// SPDX-License-Identifier: LicenseRef-MITNC-1.0
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useApi, postJson } from '../api.js';

function toForm(cfg) {
  const c = cfg || {};
  return {
    title: c.title || '',
    intro: c.intro || '',
    howTitle: (c.how && c.how.title) || '',
    howItems: ((c.how && c.how.items) || []).join('\n'),
    securityTitle: (c.security && c.security.title) || '',
    securityItems: ((c.security && c.security.items) || []).join('\n'),
    faqTitle: (c.faq && c.faq.title) || '',
    faq: ((c.faq && c.faq.items) || []).map((x) => ({ q: x.q || '', a: x.a || '', admin_a: x.admin_a || '' })),
    links: (Array.isArray(c.links) && c.links.length ? c.links : [{ label: '前往 DeepSeek 开放平台 ↗', url: 'https://platform.deepseek.com/api_keys' }])
      .map((x) => ({ label: x.label || '', url: x.url || '' })),
  };
}

function fromForm(f) {
  const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);
  return {
    title: String(f.title || '').trim(),
    intro: String(f.intro || '').trim(),
    how: { title: String(f.howTitle || '').trim(), items: lines(f.howItems) },
    security: { title: String(f.securityTitle || '').trim(), items: lines(f.securityItems) },
    faq: {
      title: String(f.faqTitle || '').trim(),
      items: (f.faq || []).map((x) => ({ q: String(x.q || '').trim(), a: String(x.a || '').trim(), admin_a: String(x.admin_a || '').trim() })).filter((x) => x.q || x.a || x.admin_a),
    },
    links: (f.links || []).map((x) => ({ label: String(x.label || '').trim(), url: String(x.url || '').trim() })),
  };
}

export default function ConsoleConfig() {
  const { data, err, loading } = useApi('/auth-api/admin/key-help');
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();

  useEffect(() => {
    if (data && data.ok && form === null) setForm(toForm(data.config));
  }, [data, form]);

  if (loading && !form) return <div><div className="page-head"><h1>控制台配置</h1></div><div className="kc-loading">正在加载配置…</div></div>;
  if (err && !form) return <div><div className="page-head"><h1>控制台配置</h1></div><div className="kc-msg bad">{err}</div></div>;
  if (!form) return <div><div className="page-head"><h1>控制台配置</h1></div><div className="kc-loading">暂无配置</div></div>;

  const patch = (p) => setForm((prev) => ({ ...prev, ...p }));
  const faqChange = (i, key, value) => setForm((prev) => ({
    ...prev,
    faq: prev.faq.map((x, idx) => (idx === i ? { ...x, [key]: value } : x)),
  }));
  const faqAdd = () => setForm((prev) => ({ ...prev, faq: [...prev.faq, { q: '', a: '', admin_a: '' }] }));
  const faqDel = (i) => setForm((prev) => ({ ...prev, faq: prev.faq.filter((_, idx) => idx !== i) }));
  const linkChange = (i, key, value) => setForm((prev) => ({
    ...prev,
    links: prev.links.map((x, idx) => (idx === i ? { ...x, [key]: value } : x)),
  }));
  const linkAdd = () => setForm((prev) => ({ ...prev, links: [...prev.links, { label: '', url: '' }] }));
  const linkDel = (i) => setForm((prev) => (prev.links.length <= 1 ? prev : { ...prev, links: prev.links.filter((_, idx) => idx !== i) }));

  const save = async () => {
    if (busy) return;
    setBusy(true); setErrMsg(''); setMsg('');
    try {
      const j = await postJson('/auth-api/admin/key-help', { config: fromForm(form) });
      setForm(toForm(j.config));
      setMsg('已保存，用户刷新个人控制台后即可看到新内容');
    } catch (e) {
      setErrMsg(e.message || '保存失败');
    }
    setBusy(false);
  };

  const loadDefaults = () => {
    if (!data || !data.defaults) return;
    if (!window.confirm('将表单恢复为默认说明内容？需要点击「保存配置」后才会生效。')) return;
    setForm(toForm(data.defaults));
    setErrMsg(''); setMsg('已载入默认内容，点击「保存配置」后生效');
  };

  const KC_TABS = [
    ['basic', '说明卡'],
    ['how', '获取步骤'],
    ['security', '安全提示'],
    ['faq', '常见问题', form.faq.length],
    ['links', '底部链接', form.links.length],
  ];
  const rawTab = searchParams.get('tab');
  const tab = KC_TABS.some(([id]) => id === rawTab) ? rawTab : 'basic';
  const selectTab = (id) => {
    const next = new URLSearchParams(searchParams);
    if (id === 'basic') next.delete('tab'); else next.set('tab', id);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="kc-page">
      <div className="page-head">
        <h1>控制台配置</h1>
        <p>配置个人控制台「我的 API Key」页面右侧说明卡的内容；仅调整内部文案，不改变该区域的布局。保存后用户刷新个人控制台即生效。</p>
      </div>

      <div className="kc-tabs" role="tablist" aria-label="控制台配置分区">
        {KC_TABS.map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={'kc-tab-' + id}
            aria-selected={tab === id}
            aria-controls={'kc-panel-' + id}
            tabIndex={tab === id ? 0 : -1}
            className={'kc-tab' + (tab === id ? ' on' : '')}
            onClick={() => selectTab(id)}
          >
            {label}
            {typeof count === 'number' ? <span>{count}</span> : null}
          </button>
        ))}
      </div>

      <div className="kc-tabpanel" role="tabpanel" id={'kc-panel-' + tab} aria-labelledby={'kc-tab-' + tab}>
        {tab === 'basic' && (
          <div className="panel kc-panel">
            <div className="panel-head">
              <b>右侧说明卡</b>
              <span>API Key 页面 · 关于 API Key</span>
              <span className="right">所有登录用户可见</span>
            </div>
            <div className="kc-grid">
              <label className="kc-field">
                <span>卡片标题</span>
                <input className="kc-input" value={form.title} maxLength={80} onChange={(e) => patch({ title: e.target.value })} placeholder="关于 API Key" />
              </label>
              <label className="kc-field kc-field-wide">
                <span>简介</span>
                <textarea className="kc-textarea" rows={4} value={form.intro} maxLength={1200} onChange={(e) => patch({ intro: e.target.value })} placeholder="卡片顶部的说明文字" />
              </label>
            </div>
          </div>
        )}

        {tab === 'how' && (
          <div className="panel kc-panel">
            <div className="panel-head"><b>获取步骤</b><span>展示为有序列表</span></div>
            <label className="kc-field">
              <span>小节标题</span>
              <input className="kc-input" value={form.howTitle} maxLength={60} onChange={(e) => patch({ howTitle: e.target.value })} placeholder="如何获取" />
            </label>
            <label className="kc-field kc-field-gap">
              <span>步骤列表 <em>每行一条</em></span>
              <textarea className="kc-textarea" rows={9} value={form.howItems} onChange={(e) => patch({ howItems: e.target.value })} placeholder={'登录 platform.deepseek.com\n左侧进入 API keys → 点击 创建 API key\n复制 sk- 开头的那串字符\n回到本页，粘贴并保存'} />
            </label>
          </div>
        )}

        {tab === 'security' && (
          <div className="panel kc-panel">
            <div className="panel-head"><b>安全提示</b><span>展示为无序列表</span></div>
            <label className="kc-field">
              <span>小节标题</span>
              <input className="kc-input" value={form.securityTitle} maxLength={60} onChange={(e) => patch({ securityTitle: e.target.value })} placeholder="安全提示" />
            </label>
            <label className="kc-field kc-field-gap">
              <span>提示列表 <em>每行一条</em></span>
              <textarea className="kc-textarea" rows={9} value={form.securityItems} onChange={(e) => patch({ securityItems: e.target.value })} placeholder={'不要与他人共享，也不要提交到 Git 仓库或公开的代码里。\n本站以 AES-256-GCM 加密保存，仅你本人与运维可读，页面不会回显完整明文。'} />
            </label>
          </div>
        )}

        {tab === 'faq' && (
          <div className="panel kc-panel">
            <div className="panel-head">
              <b>常见问题</b>
              <span>普通用户回答对所有人显示；管理员专属回答仅管理员登录时显示</span>
              <button type="button" className="kc-add-btn" onClick={faqAdd}>+ 添加问题</button>
            </div>
            <label className="kc-field kc-faq-title-field">
              <span>小节标题</span>
              <input className="kc-input" value={form.faqTitle} maxLength={60} onChange={(e) => patch({ faqTitle: e.target.value })} placeholder="常见问题" />
            </label>
            {form.faq.length === 0 ? <div className="kc-empty">暂无常见问题；可点击右上角「添加问题」或留空不显示该小节。</div> : null}
            <div className="kc-faq-list">
              {form.faq.map((it, i) => (
                <div className="kc-faq-item" key={i}>
                  <div className="kc-faq-head">
                    <span className="kc-faq-no">问题 {i + 1}</span>
                    <button type="button" className="kc-remove-btn" onClick={() => faqDel(i)}>删除</button>
                  </div>
                  <label className="kc-field">
                    <span>问题</span>
                    <input className="kc-input" value={it.q} maxLength={120} onChange={(e) => faqChange(i, 'q', e.target.value)} placeholder="例如：保存后多久生效？" />
                  </label>
                  <div className="kc-faq-answers">
                    <label className="kc-field">
                      <span>回答 <em>普通用户 / 管理员默认共用</em></span>
                      <textarea className="kc-textarea" rows={4} value={it.a} maxLength={1200} onChange={(e) => faqChange(i, 'a', e.target.value)} placeholder="普通用户看到的回答" />
                    </label>
                    <label className="kc-field">
                      <span>管理员专属回答 <em>可选，留空则共用上方回答</em></span>
                      <textarea className="kc-textarea" rows={4} value={it.admin_a} maxLength={1200} onChange={(e) => faqChange(i, 'admin_a', e.target.value)} placeholder="仅管理员登录时显示；留空则使用左侧回答" />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'links' && (
          <div className="panel kc-panel">
            <div className="panel-head">
              <b>底部链接</b>
              <span>说明卡最下方入口，可添加多个（最多 20 个）；至少保留 1 个</span>
              <button type="button" className="kc-add-btn" onClick={linkAdd} disabled={form.links.length >= 20} title={form.links.length >= 20 ? '底部链接最多 20 个' : ''}>+ 添加链接</button>
            </div>
            <div className="kc-link-list">
              {form.links.map((ln, i) => (
                <div className="kc-link-item" key={i}>
                  <div className="kc-link-item-head">
                    <span className="kc-faq-no">链接 {i + 1}</span>
                    <button type="button" className="kc-remove-btn" onClick={() => linkDel(i)} disabled={form.links.length <= 1} title={form.links.length <= 1 ? '至少保留 1 个底部链接' : ''}>删除</button>
                  </div>
                  <div className="kc-link-fields">
                    <label className="kc-field kc-link-label">
                      <span>链接文字</span>
                      <input className="kc-input" value={ln.label} maxLength={100} onChange={(e) => linkChange(i, 'label', e.target.value)} placeholder="前往 DeepSeek 开放平台 ↗" />
                    </label>
                    <label className="kc-field kc-link-url">
                      <span>链接地址</span>
                      <input className="kc-input" value={ln.url} maxLength={500} onChange={(e) => linkChange(i, 'url', e.target.value)} placeholder="https://platform.deepseek.com/api_keys" />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="kc-actions">
        <button type="button" className="sk-btn" onClick={save} disabled={busy}>{busy ? '保存中…' : '保存配置'}</button>
        <button type="button" className="kc-btn-ghost" onClick={loadDefaults} disabled={busy}>载入默认内容</button>
        {msg ? <span className="kc-msg ok">{msg}</span> : null}
        {errMsg ? <span className="kc-msg bad">{errMsg}</span> : null}
      </div>
    </div>
  );
}
