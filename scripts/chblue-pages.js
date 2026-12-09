/* 作品集首页、项目页、文章列表数据与评论配置的生成脚本（Hexo 启动时自动加载 scripts/ 目录）。 */
'use strict';

const fs = require('fs');
const path = require('path');

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const isExternal = (href) => /^https?:\/\//.test(href);
const linkAttrs = (href) => (isExternal(href) ? ' target="_blank" rel="noopener noreferrer"' : '');

function statusClass(status) {
  if (status === '已上线') return 'cb-status--live';
  if (status === '持续迭代') return 'cb-status--active';
  return 'cb-status--lab';
}

function renderProjects(projects, urlFor) {
  return projects
    .map((p) => {
      const frameClass = p.isWideImage ? 'cb-project__frame is-wide-frame' : 'cb-project__frame';
      const image = `<img src="${esc(urlFor(p.image))}" alt="${esc(p.imageAlt)}" loading="lazy" decoding="async" class="${p.isWideImage ? 'is-wide' : ''}">`;
      const browserChrome = `<div class="cb-project__chrome" aria-hidden="true"><span></span><span></span><span></span></div>`;
      const innerPreview = `${browserChrome}<div class="${frameClass}">${image}</div>`;
      const preview = p.liveUrl
        ? `<a class="cb-project__preview" href="${esc(p.liveUrl)}"${linkAttrs(p.liveUrl)} aria-label="在线体验：${esc(p.name)}">${innerPreview}</a>`
        : `<div class="cb-project__preview">${innerPreview}</div>`;
      return `
    <article class="cb-project cb-reveal">
      ${preview}
      <div class="cb-project__body">
        <div class="cb-project__meta">
          <span class="cb-label">${esc(p.label)}</span>
          <span class="cb-status ${statusClass(p.status)}"><i class="cb-status__dot" aria-hidden="true"></i>${esc(p.status)}</span>
        </div>
        <h3 class="cb-project__title">${esc(p.name)}</h3>
        <p class="cb-muted">${esc(p.description)}</p>
        <ul class="cb-chips">${(p.highlights || []).map((h) => `<li class="cb-chip">${esc(h)}</li>`).join('')}</ul>
        ${p.techStack?.length ? `<p class="cb-tech">${p.techStack.map(esc).join(' · ')}</p>` : ''}
        <div class="cb-links">
          ${p.liveUrl ? `<a class="cb-btn cb-btn--sm cb-btn--primary" href="${esc(p.liveUrl)}"${linkAttrs(p.liveUrl)}>在线体验 ↗</a>` : ''}
          ${p.githubUrl ? `<a class="cb-btn cb-btn--sm cb-btn--ghost" href="${esc(p.githubUrl)}"${linkAttrs(p.githubUrl)}>${esc(p.githubLabel || '查看源码')}</a>` : ''}
        </div>
      </div>
    </article>`;
    })
    .join('');
}

function renderProjectsSection(data, urlFor) {
  const s = data.profile.projects_section;
  return `
  <section id="projects" class="cb-section">
    <p class="cb-kicker">${esc(s.kicker)}</p>
    <h2 class="cb-section__title">${esc(s.title)}</h2>
    <p class="cb-muted cb-lead">${data.projects.length} ${esc(s.intro)}</p>
    <div class="cb-projects">${renderProjects(data.projects, urlFor)}</div>
  </section>`;
}

function renderAvailability(av, emailHref, emailDisplay, urlFor) {
  const val = (v) =>
    Array.isArray(v)
      ? `[${v.map((x) => `<span class="cb-json-str">"${esc(x)}"</span>`).join(', ')}]`
      : `<span class="cb-json-str">"${esc(v)}"</span>`;
  const lines = av.fields
    .map((f, i) => `  <span class="cb-json-key">"${esc(f.key)}"</span>: ${val(f.value)}${i < av.fields.length - 1 ? ',' : ''}`)
    .join('\n');
  const resumeHref = av.resume_href
    ? urlFor(av.resume_href)
    : `${emailHref}?subject=${encodeURIComponent('索取简历 - Chenblue')}`;
  return `
  <aside id="opportunities" class="cb-terminal" aria-labelledby="opportunities-title">
    <div class="cb-terminal__bar">
      <div class="cb-terminal__title">
        <span class="cb-terminal__dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <h2 id="opportunities-title" class="cb-terminal__file">status.json · ${esc(av.note)}</h2>
      </div>
      <span class="cb-terminal__badge"><i class="cb-pulse" aria-hidden="true"></i>Open to Intern</span>
    </div>
    <pre class="cb-availability"><code>{\n${lines}\n}</code></pre>
    <div class="cb-terminal__foot">
      <a class="cb-terminal__link" href="${esc(resumeHref)}">${esc(av.resume_label)}</a>
      <button type="button" class="cb-copy-btn" data-copy="${esc(emailDisplay)}">复制邮箱</button>
    </div>
  </aside>`;
}

const CLIENT_ENHANCEMENT_SCRIPT = `
<script>
(function () {
  document.querySelectorAll('.cb-copy-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var text = btn.getAttribute('data-copy');
      if (!text) return;
      var done = function () {
        var orig = btn.textContent;
        btn.textContent = '已复制 ✓';
        btn.classList.add('is-copied');
        setTimeout(function () {
          btn.textContent = orig;
          btn.classList.remove('is-copied');
        }, 1800);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(done);
      } else {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta);
        done();
      }
    });
  });

  document.querySelectorAll('.cb-print-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      window.print();
    });
  });

  var els = document.querySelectorAll('.cb-reveal');
  if (!els.length) return;
  if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    els.forEach(function (el) { el.classList.add('is-visible'); });
    return;
  }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        io.unobserve(entry.target);
      }
    });
  }, { rootMargin: '0px 0px -40px 0px', threshold: 0.08 });
  els.forEach(function (el) { io.observe(el); });
})();
</script>`;

function renderHome(ctx) {
  const data = ctx.site.data;
  const urlFor = ctx.url_for.bind(ctx);
  const p = data.profile;

  const emailItem = p.contact.links.find((link) => link.label === 'Email') || p.contact.links[0];
  const posts = ctx.site.posts.sort('date', -1).toArray();
  const latest = posts.slice(0, 4);
  const latestHtml = latest
    .map((post) => {
      const tag = post.tags && post.tags.length ? post.tags.data[0].name : '笔记';
      return `
      <article class="cb-post cb-reveal">
        <div class="cb-post__meta">
          <time class="cb-mono cb-muted">${post.date.format('YYYY-MM-DD')}</time>
          <span class="cb-chip cb-chip--soft">${esc(tag)}</span>
        </div>
        <h3 class="cb-post__title"><a href="${urlFor(post.path)}">${esc(post.title)}</a></h3>
        <p class="cb-post__desc cb-muted">${esc(post.description || '点击查看文章详情与笔记内容。')}</p>
        <div class="cb-post__foot">
          <a class="cb-link" href="${urlFor(post.path)}">→ 阅读全文</a>
        </div>
      </article>`;
    })
    .join('');

  const skills = data.skills
    .map(
      (g, i) => `
      <article class="cb-skill cb-reveal">
        <p class="cb-kicker">${String(i + 1).padStart(2, '0')}</p>
        <h3 class="cb-skill__title">${esc(g.title)}</h3>
        <p class="cb-muted cb-small">${esc(g.description)}</p>
        <ul class="cb-chips">${g.skills.map((s) => `<li class="cb-chip cb-chip--soft">${esc(s)}</li>`).join('')}</ul>
      </article>`,
    )
    .join('');

  const heroActions = p.hero.links
    .map((l, idx) => {
      const cls =
        idx === 0
          ? 'cb-btn cb-btn--primary'
          : idx === 1
            ? 'cb-btn cb-btn--ghost'
            : 'cb-btn cb-btn--text';
      return `<a class="${cls}" href="${esc(l.href)}"${linkAttrs(l.href)}>${esc(l.text)}</a>`;
    })
    .join('');

  return `
<div class="cb-home">
  <section class="cb-hero-grid">
    <div class="cb-hero">
      <p class="cb-eyebrow"><i class="cb-eyebrow__dot" aria-hidden="true"></i>${esc(p.hero.meta)}</p>
      <h1 class="cb-hero__title">${esc(p.hero.title)}</h1>
      <p class="cb-hero__intro">${esc(p.hero.intro)}</p>
      <div class="cb-hero__actions">${heroActions}</div>
    </div>
    ${renderAvailability(p.availability, emailItem.href, emailItem.value, urlFor)}
  </section>

  <section id="about" class="cb-section">
    <div class="cb-about">
      <div class="cb-about__intro">
        <p class="cb-kicker">${esc(p.about.kicker)}</p>
        <h2 class="cb-section__title">${esc(p.about.title)}</h2>
        <p class="cb-muted cb-lead">${esc(p.about.intro)}</p>
        <dl class="cb-meta-grid">
          ${p.about.meta.map(([k, v]) => `<div><dt class="cb-label">${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
        </dl>
      </div>
      <div class="cb-skills">${skills}</div>
    </div>
  </section>

  ${renderProjectsSection(data, urlFor)}

  <section id="latest" class="cb-section">
    <div class="cb-section__head">
      <div>
        <p class="cb-kicker">${esc(p.latest_section.kicker)}</p>
        <h2 class="cb-section__title">${esc(p.latest_section.title)}</h2>
        <p class="cb-muted cb-lead">${esc(p.latest_section.intro)}</p>
      </div>
      <a class="cb-btn cb-btn--ghost cb-section__more" href="${urlFor('/blog/')}">浏览全部文章（${posts.length}）→</a>
    </div>
    <div class="cb-posts">${latestHtml}</div>
  </section>

  <section id="contact" class="cb-section">
    <div class="cb-contact cb-reveal">
      <div>
        <p class="cb-kicker">${esc(p.contact.kicker)}</p>
        <h2 class="cb-section__title">${esc(p.contact.title)}</h2>
        <p class="cb-muted cb-lead">${esc(p.contact.intro)}</p>
      </div>
      <div class="cb-contact__side">
        <div class="cb-contact__list">
          ${p.contact.links
            .map(
              (l) => `<a href="${esc(l.href)}"${linkAttrs(l.href)}><span class="cb-muted">${esc(l.label)}</span><span class="cb-link">${esc(l.value)}</span></a>`,
            )
            .join('')}
        </div>
        <div class="cb-qr-card">
          <div class="cb-qr-box" aria-hidden="true">
            <img class="cb-qr-img cb-qr-img--light" src="${urlFor('/images/qrcode/chblue-qr-light.svg')}" alt="Chenblue 个人作品集二维码" loading="lazy" decoding="async">
            <img class="cb-qr-img cb-qr-img--dark" src="${urlFor('/images/qrcode/chblue-qr-dark.svg')}" alt="Chenblue 个人作品集二维码" loading="lazy" decoding="async">
          </div>
          <div class="cb-qr-card__body">
            <p class="cb-qr-card__title">扫码访问 · 分享名片</p>
            <p class="cb-muted cb-small">手机扫码浏览 www.chblue.cc，或保存分享名片图。</p>
            <div class="cb-qr-card__actions">
              <a class="cb-btn cb-btn--sm cb-btn--ghost cb-qr-dl--light" href="${urlFor('/images/qrcode/chblue-card-light.png')}" download="chenblue-card-light.png">下载分享名片 ↓</a>
              <a class="cb-btn cb-btn--sm cb-btn--ghost cb-qr-dl--dark" href="${urlFor('/images/qrcode/chblue-card-dark.png')}" download="chenblue-card-dark.png">下载分享名片 ↓</a>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>
</div>${CLIENT_ENHANCEMENT_SCRIPT}`;
}

function renderResume(ctx) {
  const r = ctx.site.data.resume;
  if (!r) return '<div class="cb-home"><p class="cb-muted">简历数据未配置。</p></div>';
  const urlFor = ctx.url_for.bind(ctx);
  const m = r.meta || {};
  const mailtoFull = `mailto:${m.email || ''}?subject=${encodeURIComponent(m.emailSubject || '索取完整版简历')}`;

  const avatarHtml = m.avatar
    ? `<div class="cb-resume-avatar"><img src="${esc(urlFor(m.avatar))}" alt="${esc(m.avatarAlt || m.name)}" loading="lazy" decoding="async"></div>`
    : '';

  const contactLinksHtml = (m.links || [])
    .map((item) => {
      const copyBtn = item.copyable
        ? `<button type="button" class="cb-resume-copy cb-copy-btn" data-copy="${esc(item.value)}" aria-label="复制 ${esc(item.label)}">复制</button>`
        : '';
      return `
      <span class="cb-resume-meta-item">
        <span class="cb-label">${esc(item.label)}</span>
        <a class="cb-link" href="${esc(item.href)}"${linkAttrs(item.href)}>${esc(item.value)}</a>
        ${copyBtn}
      </span>`;
    })
    .join('');

  const actionsHtml = m.pdfUrl
    ? `
      <a class="cb-btn cb-btn--primary" href="${esc(urlFor(m.pdfUrl))}" download>${esc(m.pdfLabel || '下载脱敏 PDF')} ↓</a>
      <button type="button" class="cb-btn cb-btn--ghost cb-print-btn">${esc(m.printLabel || '打印 A4')}</button>
      <a class="cb-btn cb-btn--text" href="${esc(mailtoFull)}">索取完整版 ↗</a>`
    : `
      <button type="button" class="cb-btn cb-btn--primary cb-print-btn">${esc(m.printLabel || '导出 / 打印脱敏 PDF')}</button>
      <a class="cb-btn cb-btn--ghost" href="${esc(mailtoFull)}">邮件索取完整版 ↗</a>`;

  const highlightsHtml = (r.highlights || [])
    .map(
      (h) => `
      <div class="cb-resume-stat cb-reveal">
        <div class="cb-resume-stat__val">${esc(h.value)}</div>
        <div class="cb-resume-stat__label">${esc(h.label)}</div>
        <div class="cb-resume-stat__detail">${esc(h.detail)}</div>
      </div>`,
    )
    .join('');

  const eduItemsHtml = (r.education?.items || [])
    .map(
      (e) => `
      <article class="cb-resume-edu cb-reveal">
        <div class="cb-resume-edu__head">
          <div class="cb-resume-edu__school-wrap">
            <h3 class="cb-resume-edu__school">${esc(e.school)}</h3>
            ${e.tag ? `<span class="cb-resume-badge">${esc(e.tag)}</span>` : ''}
          </div>
          <span class="cb-mono cb-muted">${esc(e.period)}</span>
        </div>
        <p class="cb-resume-edu__major">${esc(e.major)} · ${esc(e.degree)}</p>
        ${e.note ? `<p class="cb-muted cb-small">${esc(e.note)}</p>` : ''}
      </article>`,
    )
    .join('');

  const honorsHtml = (r.education?.honors || [])
    .map((h) => `<li class="cb-chip cb-chip--soft">${esc(h)}</li>`)
    .join('');

  const skillsHtml = (r.skills?.groups || [])
    .map(
      (g, idx) => `
      <article class="cb-resume-skill cb-reveal">
        <div class="cb-resume-skill__head">
          <span class="cb-kicker">${String(idx + 1).padStart(2, '0')}</span>
          <h3 class="cb-resume-skill__title">${esc(g.name)}</h3>
        </div>
        ${g.summary ? `<p class="cb-muted cb-small">${esc(g.summary)}</p>` : ''}
        <ul class="cb-chips">${(g.tags || []).map((t) => `<li class="cb-chip">${esc(t)}</li>`).join('')}</ul>
      </article>`,
    )
    .join('');

  const expHtml = (r.experience?.items || [])
    .map(
      (exp) => `
      <article class="cb-resume-card cb-reveal">
        <div class="cb-resume-card__head">
          <div>
            <div class="cb-resume-card__title-row">
              <h3 class="cb-resume-card__title">${esc(exp.company)}</h3>
              ${exp.badge ? `<span class="cb-status cb-status--live"><i class="cb-status__dot" aria-hidden="true"></i>${esc(exp.badge)}</span>` : ''}
            </div>
            <p class="cb-resume-card__sub">${esc(exp.role)}</p>
          </div>
          <span class="cb-mono cb-muted">${esc(exp.period)}</span>
        </div>
        ${exp.techStack?.length ? `<ul class="cb-chips cb-resume-stack">${exp.techStack.map((t) => `<li class="cb-chip cb-chip--soft">${esc(t)}</li>`).join('')}</ul>` : ''}
        ${exp.scope ? `<p class="cb-resume-scope">${esc(exp.scope)}</p>` : ''}
        <div class="cb-resume-points-grid">
          ${(exp.points || [])
            .map(
              (pt) => `
            <div class="cb-resume-point-box">
              <h4 class="cb-resume-point-box__title">${esc(pt.title)}</h4>
              <p class="cb-small">${esc(pt.detail)}</p>
            </div>`,
            )
            .join('')}
        </div>
      </article>`,
    )
    .join('');

  const projHtml = (r.projects?.items || [])
    .map(
      (proj) => `
      <article class="cb-resume-card cb-reveal">
        <div class="cb-resume-card__head">
          <div>
            <div class="cb-resume-card__title-row">
              <h3 class="cb-resume-card__title">${esc(proj.name)}</h3>
              ${proj.subtitle ? `<span class="cb-muted cb-resume-card__dash">— ${esc(proj.subtitle)}</span>` : ''}
            </div>
          </div>
          ${
            proj.liveUrl || proj.githubUrl
              ? `<div class="cb-resume-card__links">
                  ${proj.liveUrl ? `<a class="cb-btn cb-btn--sm cb-btn--primary" href="${esc(proj.liveUrl)}"${linkAttrs(proj.liveUrl)}>在线体验 ↗</a>` : ''}
                  ${proj.githubUrl ? `<a class="cb-btn cb-btn--sm cb-btn--ghost" href="${esc(proj.githubUrl)}"${linkAttrs(proj.githubUrl)}>GitHub</a>` : ''}
                </div>`
              : ''
          }
        </div>
        ${proj.techStack?.length ? `<ul class="cb-chips cb-resume-stack">${proj.techStack.map((t) => `<li class="cb-chip cb-chip--soft">${esc(t)}</li>`).join('')}</ul>` : ''}
        ${
          proj.metrics?.length
            ? `<div class="cb-resume-metrics">${proj.metrics.map((mt) => `<span class="cb-resume-metric">${esc(mt)}</span>`).join('')}</div>`
            : ''
        }
        ${proj.summary ? `<p class="cb-resume-scope">${esc(proj.summary)}</p>` : ''}
        <ul class="cb-resume-list">
          ${(proj.points || [])
            .map(
              (pt) => `
            <li>
              <strong>${esc(pt.title)}：</strong>${esc(pt.detail)}
            </li>`,
            )
            .join('')}
        </ul>
      </article>`,
    )
    .join('');

  const researchHtml = (r.research?.items || [])
    .map((paper) => {
      const statusCls = paper.status === 'accepted' ? 'cb-status--live' : 'cb-status--active';
      return `
      <article class="cb-resume-card cb-reveal">
        <div class="cb-resume-card__head">
          <div>
            <h3 class="cb-resume-card__title">${esc(paper.title)}</h3>
            ${paper.enTitle ? `<p class="cb-resume-paper-en">${esc(paper.enTitle)}</p>` : ''}
          </div>
          ${paper.venue ? `<span class="cb-status ${statusCls}"><i class="cb-status__dot" aria-hidden="true"></i>${esc(paper.venue)}</span>` : ''}
        </div>
        ${
          paper.metrics?.length
            ? `<div class="cb-resume-metrics">${paper.metrics.map((mt) => `<span class="cb-resume-metric">${esc(mt)}</span>`).join('')}</div>`
            : ''
        }
        <p class="cb-small cb-resume-paper-abs">${esc(paper.summary)}</p>
      </article>`;
    })
    .join('');

  return `
<div class="cb-home cb-resume">
  <header class="cb-resume-hero">
    <div class="cb-resume-hero__top">
      <div class="cb-resume-hero__main">
        ${avatarHtml}
        <div class="cb-resume-hero__text">
          <p class="cb-eyebrow"><i class="cb-eyebrow__dot" aria-hidden="true"></i>${esc(m.badge)}</p>
          <h1 class="cb-resume-hero__name">${esc(m.name)}</h1>
          <p class="cb-resume-hero__tagline">${esc(m.tagline)}</p>
          <div class="cb-resume-meta">${contactLinksHtml}</div>
        </div>
      </div>
      <div class="cb-resume-print-qr" aria-hidden="true">
        <img src="${urlFor('/images/qrcode/chblue-qr-light.svg')}" alt="Chenblue 作品集二维码">
        <span>在线作品集<br>www.chblue.cc</span>
      </div>
    </div>
    <div class="cb-resume-hero__actions">${actionsHtml}</div>
  </header>

  <nav class="cb-resume-toc" aria-label="简历目录">
    <a href="#resume-education">01 教育经历</a>
    <a href="#resume-skills">02 专业技能</a>
    <a href="#resume-experience">03 实习经历</a>
    <a href="#resume-projects">04 项目经历</a>
    <a href="#resume-research">05 科研论文</a>
  </nav>

  <section class="cb-resume-stats" aria-label="核心成果速览">
    ${highlightsHtml}
  </section>

  <section id="resume-education" class="cb-resume-section">
    <p class="cb-kicker">${esc(r.education.kicker)}</p>
    <h2 class="cb-resume-section__title">${esc(r.education.title)}</h2>
    <div class="cb-resume-edu-grid">${eduItemsHtml}</div>
    ${honorsHtml ? `<div class="cb-resume-honors"><span class="cb-label">竞赛与荣誉</span><ul class="cb-chips">${honorsHtml}</ul></div>` : ''}
  </section>

  <section id="resume-skills" class="cb-resume-section">
    <p class="cb-kicker">${esc(r.skills.kicker)}</p>
    <h2 class="cb-resume-section__title">${esc(r.skills.title)}</h2>
    <div class="cb-resume-skills-grid">${skillsHtml}</div>
  </section>

  <section id="resume-experience" class="cb-resume-section">
    <p class="cb-kicker">${esc(r.experience.kicker)}</p>
    <h2 class="cb-resume-section__title">${esc(r.experience.title)}</h2>
    <div class="cb-resume-stack-list">${expHtml}</div>
  </section>

  <section id="resume-projects" class="cb-resume-section">
    <p class="cb-kicker">${esc(r.projects.kicker)}</p>
    <h2 class="cb-resume-section__title">${esc(r.projects.title)}</h2>
    <div class="cb-resume-stack-list">${projHtml}</div>
  </section>

  <section id="resume-research" class="cb-resume-section">
    <p class="cb-kicker">${esc(r.research.kicker)}</p>
    <h2 class="cb-resume-section__title">${esc(r.research.title)}</h2>
    <div class="cb-resume-stack-list">${researchHtml}</div>
  </section>

  <footer class="cb-resume-footer cb-reveal">
    <div class="cb-resume-footer__info">
      <p class="cb-kicker">PRIVACY &amp; FULL VERSION</p>
      <p class="cb-resume-footer__note">${esc(m.privacyNote)}</p>
      <div class="cb-resume-footer__actions">
        <a class="cb-btn cb-btn--primary" href="${esc(mailtoFull)}">邮件联系 ↗</a>
        <button type="button" class="cb-btn cb-btn--ghost cb-copy-btn" data-copy="${esc(m.email)}">复制邮箱</button>
      </div>
    </div>
    <div class="cb-resume-footer__qr">
      <div class="cb-qr-box cb-qr-box--sm">
        <img class="cb-qr-img cb-qr-img--light" src="${urlFor('/images/qrcode/chblue-qr-light.svg')}" alt="Chenblue 个人作品集二维码" loading="lazy" decoding="async">
        <img class="cb-qr-img cb-qr-img--dark" src="${urlFor('/images/qrcode/chblue-qr-dark.svg')}" alt="Chenblue 个人作品集二维码" loading="lazy" decoding="async">
      </div>
      <div class="cb-resume-footer__qr-meta">
        <span class="cb-mono">www.chblue.cc</span>
        <span class="cb-muted cb-small">扫码访问作品集</span>
        <a class="cb-link cb-qr-dl--light" href="${urlFor('/images/qrcode/chblue-card-light.png')}" download="chenblue-card-light.png">下载名片 ↓</a>
        <a class="cb-link cb-qr-dl--dark" href="${urlFor('/images/qrcode/chblue-card-dark.png')}" download="chenblue-card-dark.png">下载名片 ↓</a>
      </div>
    </div>
  </footer>
</div>${CLIENT_ENHANCEMENT_SCRIPT}`;
}

// 页面中写 {% chblue_home %} / {% chblue_projects %} / {% chblue_resume %} 即可渲染
hexo.extend.tag.register('chblue_home', function () {
  return renderHome(hexoCtx());
});
hexo.extend.tag.register('chblue_projects', function () {
  const ctx = hexoCtx();
  return `<div class="cb-home">${renderProjectsSection(ctx.site.data, ctx.url_for.bind(ctx))}</div>${CLIENT_ENHANCEMENT_SCRIPT}`;
});
hexo.extend.tag.register('chblue_resume', function () {
  return renderResume(hexoCtx());
});

function hexoCtx() {
  const locals = hexo.locals;
  return {
    site: { data: locals.get('data'), posts: locals.get('posts') },
    url_for: hexo.extend.helper.get('url_for').bind(hexo),
  };
}

// 评论区配置：只输出 Supabase 的匿名公钥（本来就会出现在浏览器里，依赖数据库 RLS 保护）
function readEnv() {
  const env = { ...process.env };
  const file = path.join(hexo.base_dir, '.env');
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
      if (m && env[m[1]] === undefined) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return env;
}

hexo.extend.generator.register('chblue_comment_config', function () {
  const env = readEnv();
  const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL || '';
  const key = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '';
  if (!url || !key) hexo.log.warn('[chblue] 未配置 SUPABASE_URL / SUPABASE_ANON_KEY，文章评论区将显示为不可用');
  return {
    path: 'js/comment-config.js',
    data: `window.CHBLUE_COMMENTS=${JSON.stringify({ url, anonKey: key })};`,
  };
});
