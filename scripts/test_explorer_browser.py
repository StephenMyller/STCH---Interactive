#!/usr/bin/env python3
"""Real-browser regressions against the exact assembled preview artifact.

Run: python scripts/test_explorer_browser.py --site site --manifest staging-coverage.json
Requires playwright==1.57.0 and installed browsers (python -m playwright install).
No account, production website, or publishing credential is required.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import functools
import http.server
import json
import os
import re
import threading
import time
from pathlib import Path
from urllib.parse import quote, urlencode

from playwright.sync_api import sync_playwright, expect


class QuietServer(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def wait_ready(page):
    # The custom tree may be installed asynchronously after MathJax starts.
    expect(page.locator(".proof-explorer-stage .pe-tree")).to_have_count(1, timeout=60000)
    expect(page.locator(".proof-explorer-stage")).to_have_attribute(
        "data-pe-history-depth", re.compile(r"^\d+$"), timeout=60000
    )
    expect(page.locator(".pe-expanded-count")).to_have_count(0)
    metrics = page.locator(".proof-explorer-stage").evaluate(
        """stage => Object.fromEntries(Object.entries(stage.dataset).filter(([k]) =>
            ['peReadyMs','peInitializeMs','peDiscoveryMs','peDrawMs','peLayoutMs'].includes(k)))"""
    )
    print("EXPLORER STARTUP " + json.dumps(metrics), flush=True)
    page.wait_for_function(
        """() => !document.getAnimations().some(a => a.playState === 'running')""",
        timeout=15000,
    )


def settled(page):
    page.wait_for_function(
        """() => !document.getAnimations().some(a => a.playState === 'running')""",
        timeout=15000,
    )


def proof_url(base, page, proof, guide=False):
    params = {"proof-explorer": proof}
    if guide:
        params["proof-guide"] = "1"
    return base + "/" + quote(page, safe="/") + "?" + urlencode(params)


def signature(page):
    # Layout/SVG glyph IDs and local assumptions may change on redraw.
    # Structural fingerprints deliberately exclude display coordinates.
    return page.locator(".proof-explorer-stage .pe-tree").evaluate(
        """tree => Array.from(tree.querySelectorAll('.pe-node')).map(n => [
            n.classList.contains('pe-leaf'),
            n.dataset.peAnchor || '',
            n.querySelector(':scope > .pe-premises')?.children.length || 0,
            !!n.querySelector(':scope > .pe-step > .pe-rule-row a[href^="#proof-expand-"]')
        ])"""
    )


def links(page):
    return page.locator('.proof-explorer-stage a[href^="#proof-expand-"]')


def check_geometry(page):
    # Check every visible mathematical subtree for finite, positive geometry;
    # inference strokes are viewport-level SVG paths, separate from the tree.
    result = page.locator(".proof-explorer-stage .pe-tree").evaluate(
        """tree => {
            const b=tree.getBoundingClientRect();
            const lines=document.querySelectorAll('.pe-inference-lines path');
            return {w:b.width,h:b.height,valid:[b.x,b.y,b.width,b.height].every(Number.isFinite),
                invalidLines:Array.from(lines).some(p=>/NaN|Infinity/.test(p.getAttribute('d')||''))};
        }"""
    )
    assert result["valid"] and result["w"] > 0 and result["h"] > 0, result
    assert not result["invalidLines"], result


def click_expansion(page, locator):
    stage = page.locator(".proof-explorer-stage")
    old = stage.get_attribute("data-pe-history-depth")
    locator.click(timeout=15000)
    expect(stage).not_to_have_attribute("data-pe-history-depth", old, timeout=60000)
    settled(page)
    check_geometry(page)


def note(page, n):
    expect(page.locator(".pe-commentary-panel")).to_be_visible()
    expect(page.locator(".pe-commentary-progress")).to_have_text(f"{n} / 5", timeout=60000)
    settled(page)
    # Only the actual interaction advances the introduction.
    expect(page.get_by_role("button", name="Next →", exact=True)).to_have_count(0)
    body = page.locator(".pe-commentary-step:not([hidden]) .pe-commentary-body")
    expect(body.locator(".pe-commentary-instruction, button")).to_have_count(0)
    if n < 5:
        assert len(re.findall(r"\bClick\b", body.inner_text())) == 1, body.inner_text()
    else:
        expect(page.get_by_role("button", name="Finish introduction")).to_be_visible()


def highlighted(page):
    return page.locator('.pe-commentary-expand a[href^="#proof-expand-"]')


def deps(page):
    return page.get_by_role("button", name="Toggle theorem dependencies")


def screenshot(page, directory, label):
    directory.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(directory / (label + ".png")), animations="disabled")



def exercise_inline_math_typography(page, base, mi_page, tag):
    page.goto(base + "/" + quote(mi_page, safe="/"), wait_until="domcontentloaded")
    expect(page.locator("html")).to_have_class(re.compile(r"\bbook-math-ready\b"), timeout=60000)
    # The manuscript's reading text and mathematical prose share leading.
    leading = page.locator("main.bodycontainer section.textbody").evaluate("""section => {
        const ratio=e=>{const s=getComputedStyle(e);return parseFloat(s.lineHeight)/parseFloat(s.fontSize);};
        const prose=section.querySelector(':scope > p');
        const statement=section.querySelector('[class*="amsthmbody"] p');
        const proof=section.querySelector('.amsthmproof p');
        return [prose,statement,proof].map(e=>e?ratio(e):null);
    }""")
    assert all(v is not None and abs(v-1.8)<.03 for v in leading), leading
    assert page.locator("main.bodycontainer .nbg-section-start > b:first-child").evaluate_all(
        """numbers=>numbers.length>0&&numbers.every(n=>
            getComputedStyle(n).color===getComputedStyle(n.parentElement).color&&
            getComputedStyle(n).whiteSpace==='nowrap')"""), "Paragraph numbers must be neutral and nonbreaking"
    actual = page.locator("main.bodycontainer .book-inline-math-unit")
    assert actual.count() > 0, "No authored inline math groups found"
    assert actual.evaluate_all("""units => units.some(u=>u.lastChild.nodeType===3&&
        /^[.,;:!?)]/.test(u.lastChild.data))"""), "No real trailing punctuation grouped"
    expect(page.locator(".formalderivation .book-inline-math-unit:not(.derivationnote *)")).to_have_count(0)
    # Real MathJax SVG and the same hook as dynamically generated prose.
    result = page.evaluate("""async () => {
        const fixture=document.createElement('div');
        fixture.style.cssText='position:absolute;left:0;top:0;width:280px;background:inherit';
        document.querySelector('main.bodycontainer').append(fixture);
        const cases=[
            ['Before (','\\\\subseteq','-E) after','(','-E)'],
            ['Let ','A',', and others','',','],
            ['Hence ','A=B','. Next','', '.'],
            ['By ','\\\\forall','-I* we infer','', '-I*'],
            ['Use CB','\\\\in','-I here','CB','-I'],
            ['Text “','A','” and more','“','”'],
            ['ordinary ','A',' separate words','',''],
            ['(a long parenthesis ','A',' ends here)','',''],
        ];
        const rows=[];
        for(const [left,tex,right,prefix,suffix] of cases){
            const p=document.createElement('p');
            const m=await MathJax.tex2svgPromise(tex,{display:false});
            p.append(left,m,right);fixture.append(p);
            rows.push({p,m,prefix,suffix,text:p.textContent});
        }
        const linked=document.createElement('p'),a=document.createElement('a');
        a.href='#example';
        const linkedMath=await MathJax.tex2svgPromise('A',{display:false});
        a.append(linkedMath);linked.append('(',a,').');fixture.append(linked);
        const display=document.createElement('p');
        display.append('(',await MathJax.tex2svgPromise('A',{display:true}),').');
        fixture.append(display);
        const dispatch=()=>fixture.dispatchEvent(new CustomEvent('stch:inline-math-ready',{bubbles:true}));
        dispatch();dispatch();
        const results=rows.map(({p,m,prefix,suffix,text})=>{
            const u=m.closest('.book-inline-math-unit');
            const group=!!(prefix||suffix);
            return {
                prefix,suffix,group,found:!!u,
                preserved:p.textContent===text,
                original:p.contains(m),
                single: p.querySelectorAll('.book-inline-math-unit').length===(group?1:0),
                left:!prefix||u?.firstChild.data===prefix,
                right:!suffix||u?.lastChild.data===suffix,
                atomic:!group||(getComputedStyle(u).whiteSpace==='nowrap'&&
                               getComputedStyle(u).display==='inline-block')
            };
        });
        // Force a width at which the whole group must wrap, and check its
        // text punctuation still shares the formula's line.
        const first=rows[0],u=first.m.closest('.book-inline-math-unit');
        first.p.style.cssText='width:'+Math.ceil(u.getBoundingClientRect().width+4)+'px;line-height:24px;text-align:justify';
        const range=n=>{const r=document.createRange();r.selectNodeContents(n);return r.getBoundingClientRect();};
        const ranges=[u.firstChild,u.lastChild].map(range);
        const math=first.m.getBoundingClientRect();
        const overlaps=r=>r.top<math.bottom&&r.bottom>math.top;
        const wrap=ranges.every(overlaps)&&range(first.p.firstChild).bottom<=math.top+2;
        const linkUnit=a.closest('.book-inline-math-unit');
        const linkPreserved=linkUnit?.firstChild.data==='('&&
            linkUnit?.lastChild.data===').'&&a.contains(linkedMath)&&a.getAttribute('href')==='#example';
        const displayUntouched=!display.querySelector('.book-inline-math-unit');
        fixture.remove();
        return {results,wrap,linkPreserved,displayUntouched};
    }""")
    for row in result["results"]:
        assert row["found"] == row["group"] and all(row[k] for k in ("preserved", "original", "single", "left", "right", "atomic")), row
    assert result["wrap"] and result["linkPreserved"] and result["displayUntouched"], result
    print(f"PASS {tag}: inline mathematics punctuation, rule labels, wrapping, links and idempotence", flush=True)


def exercise_standalone_launchers(page, base, mi_page, tag):
    cases = {
        "Sets-Proper-Classes.html": ["prop:proper-classes-are-never-members"],
        mi_page: ["rule:mutual-inclusion"],
        "Class-Builder-Notation.html": [
            "prop:class-builder-restricted-membership-specification",
            "prop:class-builder-membership-law",
        ],
        "The-First-Classes.html": [
            "prop:russell-subclasses-not-self-membered",
            "prop:diagonal-exclusion",
            "prop:missing-subclass",
        ],
        "Class-Formation-Syntax.html": [
            "meta:restricted-unrestricted-class-formulation",
            "meta:class-formation-by-predicative-reduction",
        ],
    }
    for chapter, labels in cases.items():
        page.goto(base + "/" + quote(chapter, safe="/"), wait_until="domcontentloaded")
        expect(page.locator("html")).to_have_class(re.compile(r"\bbook-math-ready\b"), timeout=60000)
        expect(page.locator("main.bodycontainer .gentzen-microscope-link")).to_have_count(len(labels))
        for label in labels:
            statement = page.locator('[id="'+label+'"]').locator("xpath=ancestor::div[contains(@class,'amsthmbody')][1]")
            marker = statement.locator(":scope > ul.list > li > p:first-child > .listmarker")
            group = marker.locator(":scope > .gentzen-derivation-controls")
            launcher = group.locator("a.gentzen-microscope-link")
            expect(launcher).to_have_count(1)
            expect(launcher).to_be_visible()
            expect(launcher).to_have_attribute("aria-label", "Open in Proof Explorer")
            expect(launcher).to_have_attribute("target", "_blank")
            href = launcher.get_attribute("href")
            assert href and href.endswith("#"+label) and "proof-explorer=" in href, href
            positions = marker.evaluate("""m => {
                const b=m.getBoundingClientRect();
                const g=m.querySelector(':scope > .gentzen-derivation-controls').getBoundingClientRect();
                const link=m.querySelector('.gentzen-microscope-link');
                const l=link.getBoundingClientRect();
                return {right:Math.abs(g.right-b.right),top:Math.abs(g.top-b.top),
                    w:l.width,h:l.height,flex:getComputedStyle(m).display,
                    links:link.querySelectorAll('svg').length};
            }""")
            assert positions["right"] <= 2 and positions["top"] <= 2 and positions["flex"] == "flex" and positions["links"] == 1, (label, positions)
        expect(page.locator(".gentzen-symbol-fallback .gentzen-microscope-link")).to_have_count(0)
    print(f"PASS {tag}: all nine standalone Explorer launchers share statement header placement", flush=True)


def check_contents_order(page):
    contents = page.locator("nav.sidetoc .sidetoccontents")
    about = contents.get_by_role("link", name="About", exact=True)
    expect(about).to_have_count(1)
    expect(about.locator("xpath=..")).to_have_class(re.compile(r"\bgentzen-toc-about\b"))
    expect(about.locator("xpath=..").locator(".gentzen-toc-toggle")).to_have_count(0)
    expect(about.locator("xpath=..").locator(".gentzen-toc-placeholder")).to_have_count(1)
    expect(contents.get_by_role("link", name="Home", exact=True)).to_have_count(1)
    order = contents.locator(":scope > p > a").all_text_contents()
    assert order[0].strip() == "Home" and order[-1].strip() == "About", order
    assert about.locator("xpath=..").evaluate("(e)=>getComputedStyle(e).borderTopWidth") == "0px"


def check_reading_title(page):
    title = page.locator("main.bodycontainer section.textbody > h1:first-of-type")
    expect(title).to_have_text("Math Through a Logical Microscope")
    expect(title).to_be_visible()
    expect(page.locator(".book-landing-byline")).to_have_count(0)
    ornament = title.evaluate("""h => {
        const a=getComputedStyle(h,'::before'), b=getComputedStyle(h,'::after');
        return {arc:a.borderTopWidth,side:a.borderLeftWidth,
            radius:a.borderTopLeftRadius,rule:b.borderTopWidth,
            display:getComputedStyle(h).display,align:getComputedStyle(h).textAlign};
    }""")
    assert ornament == {"arc":"1px","side":"1px","radius":"50%","rule":"1px","display":"flex","align":"left"}, ornament
    # The book title and current section now form a single masthead.
    header = title.evaluate("""h => {
        const section=h.parentElement;
        const headings=[...section.querySelectorAll(':scope > h4:first-of-type,:scope > h5:first-of-type')]
            .filter(e=>getComputedStyle(e).display!=='none');
        const last=headings.at(-1),hb=h.getBoundingClientRect();
        if(!last)return null;
        return {titleBorder:getComputedStyle(h).borderBottomWidth,
            sectionBorder:getComputedStyle(last).borderBottomWidth,
            earlierBorders:headings.slice(0,-1).map(e=>getComputedStyle(e).borderBottomWidth),
            aligned:headings.every(e=>Math.abs(e.getBoundingClientRect().left-hb.left)<2),
            below:headings.every(e=>e.getBoundingClientRect().top>=hb.bottom-1),
            localSize:parseFloat(getComputedStyle(last).fontSize),
            bookSize:parseFloat(getComputedStyle(h).fontSize),
            visibleCount:headings.length,
            titleGap:parseFloat(getComputedStyle(h).marginBottom),
            sectionPadding:parseFloat(getComputedStyle(last).paddingBottom)};
    }""")
    assert header and header["titleBorder"]=="0px" and header["sectionBorder"]=="1px", header
    assert header["aligned"] and header["below"] and all(v=="0px" for v in header["earlierBorders"]), header
    assert header["bookSize"] > header["localSize"] and header["visibleCount"]==1, header
    assert header["titleGap"]>=20 and header["sectionPadding"]>=14, header


def exercise_landing(page, base, mi_page, shots, tag):
    page.goto(base + "/index.html", wait_until="domcontentloaded")
    expect(page.locator("html")).to_have_class(re.compile("book-landing"))
    title = page.locator("main.bodycontainer .titlepage h1")
    expect(title).to_have_text("Math Through a Logical Microscope")
    expect(page.locator(".book-landing-byline")).to_be_visible()
    page.wait_for_function("""() => {
        const title=document.querySelector('main.bodycontainer .titlepage');
        return title && getComputedStyle(title,'::before').borderTopWidth==='1px' &&
          getComputedStyle(title.querySelector('h1'),'::after').borderTopWidth==='1px';
    }""")
    expect(page.locator(".book-landing-primary")).to_have_count(0)
    expect(page.locator(".book-landing-prose")).to_have_count(0)
    # The real contextual panel, rather than a static homepage illustration,
    # opens by default and contains the existing authored tree.
    panel = page.locator("#gentzen-panel")
    expect(panel).to_have_attribute("aria-hidden", "false", timeout=60000)
    tree = panel.locator('.formalderivation[data-landing-demo="true"] > p > mjx-container')
    expect(tree).to_have_count(1, timeout=60000)
    expect(tree).to_be_visible(timeout=60000)
    expect(tree.locator("svg")).to_be_visible(timeout=60000)
    box = tree.bounding_box()
    # The homepage now displays a single two-premise proposition inference.
    assert box and box["width"] > 60 and box["height"] > 25, box
    if page.viewport_size["width"] >= 1360:
        expect(page.locator(".book-landing-layout > #gentzen-panel")).to_have_count(1)
        main = page.locator("main.bodycontainer").bounding_box()
        side = panel.bounding_box()
        assert main and side and side["x"] >= main["x"] + main["width"] - 2, (main, side)
    else:
        expect(page.locator(".book-landing-demo > #gentzen-panel")).to_have_count(1)
        assert panel.evaluate("(p) => getComputedStyle(p).position") == "static"
    # Both authentic controls operate on that same example.
    trigger = page.locator(".book-landing-heading .book-landing-heading-control button.gentzen-derivation-toggle")
    expect(page.locator(".book-landing-panel-explanation .gentzen-prose-control-host")).to_have_count(0)
    expect(page.locator(".book-landing-panel-explanation button")).to_have_count(0)
    expect(page.locator(".book-landing-principles li")).to_have_count(2)
    for principle in page.locator(".book-landing-principles li").all():
        assert principle.evaluate("(e)=>getComputedStyle(e).listStyleType") == "disc"
        expect(principle.locator(".listmarker")).to_be_hidden()
        assert principle.locator("p").evaluate("(e)=>parseFloat(getComputedStyle(e).lineHeight)/parseFloat(getComputedStyle(e).fontSize)") >= 1.78
    expect(page.locator(".book-landing-lead p")).to_contain_text("An interactive textbook on the foundations of mathematics")
    assert page.locator(".book-landing-lead").evaluate("(e)=>getComputedStyle(e).borderBottomWidth") == "1px"
    assert page.locator(".book-landing-lead p").evaluate("(e)=>getComputedStyle(e).textAlign") == "center"
    assert page.locator(".book-landing-panel-explanation > p").first.evaluate("(e)=>getComputedStyle(e).textAlign") == "justify"
    heading = page.locator(".book-landing-heading > p")
    explorer_heading = page.locator(".book-landing-explorer-heading > p")
    assert heading.evaluate("(e)=>getComputedStyle(e).fontSize") == explorer_heading.evaluate("(e)=>getComputedStyle(e).fontSize")
    assert heading.evaluate("(e)=>getComputedStyle(e).fontWeight") == explorer_heading.evaluate("(e)=>getComputedStyle(e).fontWeight")
    expect(trigger).to_have_count(1)
    expect(trigger).to_have_attribute("aria-label", "Hide formal derivation")
    expect(trigger).to_have_attribute("aria-expanded", "true")
    expect(trigger.locator("svg path")).to_have_count(1)
    expect(trigger).to_have_text("")
    expect(page.locator(".book-landing-demo .derivation-trigger")).to_have_count(0)
    launch = panel.get_by_role("link", name="Open in Proof Explorer")
    expect(launch).to_be_visible()
    header_box = panel.locator(".gentzen-panel-header").bounding_box()
    launch_box = launch.bounding_box()
    assert header_box and launch_box
    assert abs(header_box["x"] + header_box["width"] / 2 -
               launch_box["x"] - launch_box["width"] / 2) <= 3, (header_box, launch_box)
    # The ink measurement must have run, rather than relying on the
    # asymmetric original MathJax SVG box.
    page.wait_for_function("""() => {
        const math = document.querySelector('#gentzen-panel .formalderivation > p > mjx-container');
        return math && parseFloat(math.style.getPropertyValue('--landing-proof-ink-width')) > 0;
    }""")
    ink = tree.evaluate("""math => {
        const svg = math.querySelector('svg');
        const rects = [...svg.querySelectorAll('path, use, rect, line, polyline, polygon, circle, ellipse, text')]
            .filter(el => !el.closest('defs, clipPath, mask, symbol') &&
                getComputedStyle(el).visibility !== 'hidden')
            .map(el => el.getBoundingClientRect()).filter(r => r.width > 0 || r.height > 0);
        const area = math.closest('.formalderivation').getBoundingClientRect();
        const left = Math.min(...rects.map(r => r.left));
        const right = Math.max(...rects.map(r => r.right));
        return {width: right-left, areaWidth: area.width,
                offset: (left+right-area.left-area.right)/2};
    }""")
    if ink["width"] + 12 < ink["areaWidth"]:
        assert abs(ink["offset"]) <= 5, ink
    from urllib.parse import urlparse, parse_qs
    guide_url = urlparse(launch.get_attribute("href"))
    assert guide_url.path.endswith("/" + mi_page), guide_url
    assert parse_qs(guide_url.query) == {"proof-explorer": ["mutual-inclusion"], "proof-guide": ["1"]}
    microscope = page.locator(".book-landing-explorer-heading a.gentzen-microscope-link")
    expect(microscope).to_have_count(1)
    expect(microscope).to_have_attribute("aria-label", "Open in Proof Explorer")
    expect(microscope.locator("svg path")).to_have_count(1)
    expect(microscope).to_have_text("")
    assert microscope.get_attribute("href") == launch.get_attribute("href")
    settled(page)
    if page.viewport_size["width"] >= 1360:
        card = panel.locator(".gentzen-context-card:not([hidden])")
        explanation = page.locator(".book-landing-panel-explanation")
        def center_error():
            a, b = card.bounding_box(), explanation.bounding_box()
            assert a and b
            return abs(a["y"] + a["height"]/2 - b["y"] - b["height"]/2)
        assert center_error() <= 4, center_error()
    panel.get_by_role("button", name="Close", exact=True).click()
    expect(panel).to_have_attribute("aria-hidden", "true")
    expect(tree).to_be_hidden()
    expect(trigger).to_have_attribute("aria-label", "Show formal derivation")
    expect(trigger).to_have_attribute("aria-expanded", "false")
    trigger.focus()
    trigger.press("Enter")
    expect(panel).to_have_attribute("aria-hidden", "false")
    expect(tree).to_be_visible()
    settled(page)
    if page.viewport_size["width"] >= 1360:
        assert center_error() <= 4, center_error()
    page.evaluate("window.scrollTo(0, 0)")
    # The mathematical outline is open; the appendix is deliberately closed.
    for target, state in [("Foundations-NBG.html", "true"), ("Arithmetic.html", "true"), ("The-Language-NBG.html", "false")]:
        row = page.locator(f'nav.sidetoc a.tocsection[href^="{target}"]').locator("xpath=..")
        expect(row.locator(".gentzen-toc-toggle")).to_have_attribute("aria-expanded", state)

    # Reading navigation lives in the existing contents, not a redundant
    # final section or a second About link in the prose.
    expect(page.locator(".book-landing-reading")).to_have_count(0)
    expect(page.locator(".book-landing-panel-explanation.gentzen-linked-proof")).to_have_count(0)
    start = page.locator('nav.sidetoc a.tocsection[href^="Foundations-NBG.html"]')
    expect(start).to_have_count(1)
    begin = page.locator(".book-pagination").get_by_role("link", name="Begin Reading", exact=True)
    expect(begin).to_have_count(1)
    expect(begin).to_have_class(re.compile(r"\bbook-pagination-next\b"))
    expect(page.locator(".book-pagination").get_by_role("link", name="Next section", exact=True)).to_have_count(0)
    assert urlparse(begin.get_attribute("href")).path.endswith("/Foundations-NBG.html")
    expect(page.locator(".book-landing-prerequisites")).to_have_count(0)
    expect(page.locator(".book-landing-overview").get_by_role("link", name="Technical Appendix")).to_have_attribute("href", re.compile(r"The-Language-NBG\.html"))
    check_contents_order(page)
    about = page.locator("nav.sidetoc").get_by_role("link", name="About", exact=True)
    href = about.get_attribute("href")
    assert href and not href.startswith("#"), "About must be a separate HTML page"
    screenshot(page, shots, tag + "-home")
    begin.click()
    expect(page).to_have_url(re.compile(r"/Foundations-NBG\.html$"))
    check_reading_title(page)
    expect(page.locator("section.textbody > h4:first-of-type")).to_be_hidden()
    opening_heading = page.locator("section.textbody > h5:first-of-type")
    expect(opening_heading).to_be_visible()
    expect(opening_heading).to_contain_text("The Idea of a Class")
    expect(page.locator(".book-pagination").get_by_role("link", name="Next section", exact=True)).to_have_count(1)
    expect(page.locator(".book-pagination").get_by_role("link", name="Begin Reading", exact=True)).to_have_count(0)
    # A running paragraph marker must stay on the same line as prose.
    numbered = page.locator("section.textbody p:has(> .nbg-section-start)")
    assert numbered.count() > 0
    numbered_metrics = numbered.evaluate_all("""ps=>ps.map(p=>{
        const label=p.querySelector(':scope > .nbg-section-start'),num=label.querySelector('b');
        const s=getComputedStyle(num);
        const minor=/^§[0-9]+(?:[.][0-9]+)+$/.test(num.textContent.trim());
        const marker=num.getBoundingClientRect();
        let text=label.nextSibling;
        while(text && (text.nodeType!==3 || !text.textContent.trim())) text=text.nextSibling;
        let sameLine=true;
        if(text){
            const r=document.createRange(),offset=text.textContent.search(/[^\\s]/);
            r.setStart(text,offset);r.setEnd(text,offset+1);
            const first=r.getBoundingClientRect();
            sameLine=first.top<marker.bottom && first.bottom>marker.top;
        }
        return {number:num.textContent,minor,classified:label.classList.contains('nbg-subnumber'),
            inline:getComputedStyle(label).display==='inline',sameLine,
            neutral:s.color===getComputedStyle(p).color,
            size:parseFloat(s.fontSize),family:s.fontFamily,weight:s.fontWeight};
    })""")
    assert all(m["inline"] and m["sameLine"] and m["neutral"] and
               m["minor"]==m["classified"] for m in numbered_metrics), numbered_metrics
    # The manuscript's formerly underlined Appendix A link uses the
    # same theme-aware style as ordinary prose references.
    appendix_ref = page.locator("section.textbody p").get_by_role("link", name=re.compile(r"Appendix\s*A")).first
    expect(appendix_ref).to_be_visible()
    link_style = appendix_ref.evaluate("""a=>{
        const root=document.documentElement,old=root.getAttribute('data-book-theme');
        try {
            return ['light','dark'].map(theme=>{
                root.setAttribute('data-book-theme',theme);
                const s=getComputedStyle(a),p=a.closest('p'),wrap=a.closest('.underline');
                return {color:s.color,ink:getComputedStyle(p).color,
                    underline:s.textDecorationLine,wrapper:wrap?getComputedStyle(wrap).textDecorationLine:'none'};
            });
        } finally {
            if(old===null)root.removeAttribute('data-book-theme');
            else root.setAttribute('data-book-theme',old);
        }
    }""")
    assert all(s["color"]!=s["ink"] and s["underline"]=="none" and s["wrapper"]=="none" for s in link_style), link_style
    screenshot(page, shots, tag + "-reading")
    page.goto(base + "/" + href, wait_until="domcontentloaded")
    expect(page.get_by_role("heading", name="About", exact=True).first).to_be_visible()
    check_reading_title(page)
    expect(page.get_by_text("The present textbook commits to a kind of", exact=False).first).to_be_visible()
    essay = page.locator(".book-about-essay")
    expect(essay).to_have_count(1)
    headings = essay.locator("h4, h5, h6")
    expect(headings).to_have_count(10)
    numbers = headings.locator(".book-about-number, .book-about-subnumber").all_text_contents()
    assert [n.strip() for n in numbers] == ["§1","§1.1","§2","§3","§3.1","§4","§5","§5.1","§6","§6.1"], numbers
    expect(essay.locator(".book-about-subnumber")).to_have_count(4)
    expect(essay.locator(".nbg-section-start")).to_have_count(0)
    about_metrics = headings.evaluate_all("""hs=>hs.map(h=>{
        const n=h.querySelector('.book-about-number,.book-about-subnumber'),s=getComputedStyle(n);
        return {minor:n.classList.contains('book-about-subnumber'),size:parseFloat(s.fontSize),
            family:s.fontFamily,weight:s.fontWeight};
    })""")
    for record in numbered_metrics:
        reference = next(m for m in about_metrics if m["minor"]==record["minor"])
        assert abs(record["size"]-reference["size"])<.1 and record["weight"]==reference["weight"], (record, reference)
    geometry=essay.evaluate("""e=>{
        const section=e.closest('section.textbody'),title=section.querySelector(':scope > h1');
        const b=e.getBoundingClientRect(),t=title.getBoundingClientRect();
        const p=e.querySelector('p').getBoundingClientRect();
        return {left:b.left-t.left,right:b.right-t.right,proseLeft:p.left-t.left,
            neutral:[...e.querySelectorAll('.book-about-number,.book-about-subnumber')].every(n=>
                getComputedStyle(n).color===getComputedStyle(n.parentElement).color)};
    }""")
    assert all(abs(geometry[k])<=2 for k in ("left","right","proseLeft")) and geometry["neutral"], geometry
    # Color follows the text in both themes, never the theorem color system.
    assert essay.evaluate("""e=>{
        const root=document.documentElement,old=root.getAttribute('data-book-theme');
        try {
            return ['light','dark'].every(theme=>{
                root.setAttribute('data-book-theme',theme);
                return [...e.querySelectorAll('.book-about-number,.book-about-subnumber')].every(n=>
                    getComputedStyle(n).color===getComputedStyle(n.parentElement).color);
            });
        } finally {
            if(old===null)root.removeAttribute('data-book-theme');
            else root.setAttribute('data-book-theme',old);
        }
    }""")
    expect(page.locator(".book-landing-intro")).to_have_count(0)
    check_contents_order(page)
    expect(page.locator("nav.sidetoc").get_by_role("link", name="About", exact=True)).to_have_attribute("aria-current", "page")
    screenshot(page, shots, tag + "-about")
    appendix = page.locator("nav.sidetoc a[data-book-appendix-root]")
    expect(appendix).to_have_count(1)
    expect(appendix).to_have_attribute("href", re.compile(r"The-Language-NBG\.html"))
    appendix.click()
    expect(page).to_have_url(re.compile(r"/The-Language-NBG\.html(?:#.*)?$"))
    check_reading_title(page)
    expect(page.locator("section.textbody > h5:first-of-type")).to_contain_text("The Language of NBG")
    previous = page.locator(".book-pagination").get_by_role("link", name="Previous section", exact=True)
    expect(previous).not_to_have_attribute("href", re.compile(r"Technical-Appendix\.html"))
    previous.click()
    expect(page).not_to_have_url(re.compile(r"/Technical-Appendix\.html"))
    page.locator(".book-pagination").get_by_role("link", name="Next section", exact=True).click()
    expect(page).to_have_url(re.compile(r"/The-Language-NBG\.html(?:#.*)?$"))
    page.goto(base + "/Technical-Appendix.html#sec:technical-appendix", wait_until="domcontentloaded")
    expect(page).to_have_url(re.compile(r"/The-Language-NBG\.html(?:#.*)?$"), timeout=15000)
    print(f"PASS {tag}: shared title design and homepage-only byline", flush=True)
    print(f"PASS {tag}: homepage, separate About page, centered panel and guided launcher", flush=True)


def exercise_context_placement(page, base, tag):
    page.goto(base + "/Sets-Proper-Classes.html", wait_until="domcontentloaded")
    check_contents_order(page)
    theorem = page.locator('[class*="amsthmbody"]:has([id="rule:set-I"])')
    expect(theorem).to_have_count(1)
    # The symbol belongs to the actual heading, not a separate button row.
    trigger = theorem.locator(".listmarker button.gentzen-derivation-toggle")
    expect(trigger).to_be_visible(timeout=60000)
    expect(trigger).to_have_attribute("aria-label", "Show formal derivation")
    expect(trigger).to_have_text("")
    expect(trigger.locator("svg path")).to_have_count(1)
    title = theorem.locator(".gentzen-derivation-heading-text").bounding_box()
    button = trigger.bounding_box()
    assert title and button and title["x"]+title["width"] <= button["x"]+1, (title,button)
    trigger.click()
    expect(trigger).to_have_attribute("aria-expanded", "true")
    expect(trigger).to_have_attribute("aria-label", "Hide formal derivation")
    expect(page.locator(".gentzen-linked-proof")).to_have_count(0)
    card = page.locator("#gentzen-panel .gentzen-context-card:not([hidden])")
    expect(card).to_have_count(1)
    expect(card.locator(".formalderivation")).to_have_attribute("data-pe-context-id", "rule:set-I")
    settled(page)
    header = card.locator(".gentzen-panel-header")
    def alignment():
        return header.evaluate("(h)=>h.getBoundingClientRect().bottom") - theorem.evaluate("(t)=>t.getBoundingClientRect().top")
    assert abs(alignment()) <= 4, alignment()
    # Exercise the author override and signed CSS-length conversion using
    # the same live card and Home command that readers use to reset it.
    grip = card.get_by_role("button", name="Move formal derivation")
    item = card.locator(".formalderivation")
    item.evaluate("(el)=>{el.style.setProperty('--gentzen-placement','top');el.style.setProperty('--gentzen-vertical-offset','1rem')}")
    grip.focus()
    grip.press("Home")
    settled(page)
    rem = page.evaluate("parseFloat(getComputedStyle(document.documentElement).fontSize)")
    assert abs(alignment()-rem) <= 4, (alignment(), rem)
    item.evaluate("(el)=>{el.style.setProperty('--gentzen-placement','center');el.style.setProperty('--gentzen-vertical-offset','0pt')}")
    grip.press("Home")
    settled(page)
    a, b = card.bounding_box(), theorem.bounding_box()
    assert a and b and abs(a["y"]+a["height"]/2-b["y"]-b["height"]/2) <= 4, (a,b)
    print(f"PASS {tag}: theorem-top delimiter, author vertical offset, centered override", flush=True)
    card.get_by_role("button", name="Close", exact=True).click()
    label = "prop:proper-classes-are-never-members"
    statement = page.locator('[id="'+label+'"]').locator("xpath=ancestor::div[contains(@class,'amsthmbody')][1]")
    marker = statement.locator(":scope > ul.list > li > p:first-child > .listmarker")
    microscope = marker.locator("a.gentzen-microscope-link")
    expect(microscope).to_have_count(1)
    expect(marker.locator("button.gentzen-derivation-toggle")).to_have_count(0)
    assert "proof-explorer=prop%3Aproper-classes-are-never-members" in microscope.get_attribute("href"), microscope.get_attribute("href")
    prose = statement.locator("xpath=following-sibling::div[contains(@class,'amsthmproof')][1]")
    controls = []
    cards = []
    for passage in ("First, suppose that", "Conversely, suppose that", "The two implications establish"):
        host = prose.locator("p").filter(has_text=passage)
        expect(host).to_have_count(1)
        control = host.locator(":scope > .gentzen-derivation-prose-controls > button.gentzen-derivation-toggle")
        expect(control).to_have_count(1)
        expect(control).to_have_attribute("aria-expanded", "false")
        partial = page.locator('[id="'+control.get_attribute("aria-controls")+'"]')
        expect(partial).to_be_hidden()
        expect(partial.locator(".formalderivation .derivationnote")).to_have_count(0)
        expect(partial.locator(".proof-explorer-launch")).to_have_count(0)
        expect(partial.locator(".formalderivation")).to_have_attribute("data-pe-context-id", label)
        controls.append(control)
        cards.append(partial)
    assert len({c.get_attribute("id") for c in cards}) == 3
    for i, control in enumerate(controls):
        control.click()
        expect(cards[i]).to_be_visible()
        for other in controls[i+1:]:
            expect(other).to_have_attribute("aria-expanded", "false")
    controls[1].click()
    expect(cards[1]).to_be_hidden()
    expect(cards[0]).to_be_visible()
    expect(cards[2]).to_be_visible()
    for i in (0, 2):
        controls[i].click()
        expect(cards[i]).to_be_hidden()
    print(f"PASS {tag}: proper-class proof has three independent paragraph controls and a statement microscope", flush=True)


def exercise_subclass_placement(page, base, tag):
    page.goto(base + "/Subclasses.html", wait_until="domcontentloaded")
    panel = page.locator("#gentzen-panel")
    expect(panel).to_have_count(1, timeout=60000)
    figures = panel.locator(".gentzen-context-card:has(.sideillustration)")
    expect(figures).to_have_count(2)
    expect(panel).to_have_attribute("aria-hidden", "true")
    for figure in figures.all():
        expect(figure).to_be_hidden()
    # Each referring paragraph now has a picture symbol instead of a
    # clickable phrase. All symbols for a card share its accessible state.
    expect(page.locator("a.side-panel-link[aria-expanded=true]")).to_have_count(0)
    expect(page.locator(".gentzen-illustration-reference")).to_have_count(3)
    figure_controls = []
    for figure in figures.all():
        card_id = figure.get_attribute("id")
        assert card_id
        controls = page.locator(f'button.gentzen-illustration-toggle[aria-controls="{card_id}"]')
        assert controls.count() >= 1, card_id
        for control in controls.all():
            expect(control).to_have_attribute("aria-expanded", "false")
            expect(control).to_have_attribute("aria-label", "Show illustration")
            expect(control).to_have_text("")
            expect(control.locator("svg path")).to_have_count(1)
            expect(control.locator("xpath=../..")).to_have_class(re.compile(r"\bgentzen-prose-control-host\b"))
        figure_controls.append(controls)
    assert sorted(c.count() for c in figure_controls) == [1, 2]
    # Resizing a closed workspace must not automatically open an image.
    viewport = page.viewport_size
    page.set_viewport_size({"width": 1100, "height": viewport["height"]})
    page.set_viewport_size(viewport)
    expect(panel).to_have_attribute("aria-hidden", "true")
    for figure in figures.all():
        expect(figure).to_be_hidden()
    # Open independently; retain the compact image geometry and all
    # existing shared-control, close and rule-placement regressions.
    for i, controls in enumerate(figure_controls):
        controls.first.click()
        figure = figures.nth(i)
        expect(figure).to_be_visible(timeout=60000)
        img = figure.locator("img.lateximage")
        expect(img).to_be_visible()
        assert img.evaluate("(i)=>i.getBoundingClientRect().width <= 21*parseFloat(getComputedStyle(document.documentElement).fontSize)+1")
        for control in controls.all():
            expect(control).to_have_attribute("aria-expanded", "true")
            expect(control).to_have_attribute("aria-label", "Hide illustration")
    figures.first.get_by_role("button", name="Close", exact=True).click()
    expect(figures.first).to_be_hidden()
    expect(figures.nth(1)).to_be_visible()
    for control in figure_controls[0].all():
        expect(control).to_have_attribute("aria-expanded", "false")
    for control in figure_controls[1].all():
        expect(control).to_have_attribute("aria-expanded", "true")
    # Open from the later reference and close from the primary one.
    figure_controls[0].last.click()
    expect(figures.first).to_be_visible()
    for control in figure_controls[0].all():
        expect(control).to_have_attribute("aria-expanded", "true")
    figure_controls[0].first.click()
    expect(figures.first).to_be_hidden()
    figures.nth(1).get_by_role("button", name="Close", exact=True).click()
    expect(figures.nth(1)).to_be_hidden()
    for controls in figure_controls:
        for control in controls.all():
            expect(control).to_have_attribute("aria-expanded", "false")
    theorem = page.locator('[class*="amsthmbody"]:has([id="rule:subset-i"])')
    item = panel.locator('.formalderivation[data-pe-context-id="rule:subset-i"]')
    expect(item).to_have_count(1)
    card = item.locator("xpath=../..")
    card_id = card.get_attribute("id")
    trigger = theorem.locator(f'.listmarker button.gentzen-derivation-toggle[aria-controls="{card_id}"]')
    expect(trigger).to_have_count(1)
    trigger.click()
    expect(card).to_be_visible()
    settled(page)
    header = card.locator(".gentzen-panel-header")
    delta = header.evaluate("(h)=>h.getBoundingClientRect().bottom") - theorem.evaluate("(t)=>t.getBoundingClientRect().top")
    assert abs(delta) <= 4, delta
    print(f"PASS {tag}: initially contracted illustrations, independent controls and rule placement across intervening prose", flush=True)


def exercise_context_workspace(page, base, mi_page, shots, tag):
    page.goto(base + "/" + mi_page, wait_until="domcontentloaded")
    panel = page.locator("#gentzen-panel")
    expect(panel).to_have_count(1, timeout=60000)
    triggers = page.get_by_role("button", name="Show formal derivation", exact=True)
    expect(triggers.first).to_be_visible(timeout=60000)
    assert triggers.count() >= 2
    triggers.first.click()
    settled(page)
    triggers.first.click()
    settled(page)
    cards = panel.locator(".gentzen-context-card:not([hidden])")
    expect(cards).to_have_count(2)
    expect(cards.locator(".proof-explorer-launch")).to_have_count(2)
    assert len(set(cards.locator(".proof-explorer-launch").evaluate_all("(a) => a.map(x=>x.href)"))) == 2

    def geometry():
        return cards.evaluate_all("""cards => cards.map(c=>{
            const b=c.getBoundingClientRect();
            return {id:c.id,y:b.top+window.scrollY,h:b.height};
        }).sort((a,b)=>a.y-b.y)""")

    def no_overlap(rows):
        assert len(rows) == 2 and rows[0]["y"] + rows[0]["h"] <= rows[1]["y"] + 1, rows

    before = geometry()
    no_overlap(before)
    upper = panel.locator("#" + before[0]["id"])
    grip = upper.get_by_role("button", name="Move formal derivation")
    grip.focus()
    grip.press("End")
    settled(page)
    packed = geometry()
    no_overlap(packed)
    assert packed[0]["id"] == before[0]["id"], (before, packed)
    assert packed[0]["y"] >= before[0]["y"] - 1
    assert packed[1]["y"] >= before[1]["y"] - 1
    # Open a gap, then exercise real pointer dragging.
    grip.press("PageUp")
    settled(page)
    grip.scroll_into_view_if_needed()
    settled(page)
    handle = grip.bounding_box()
    assert handle
    previous = geometry()
    x = handle["x"] + handle["width"] / 2
    y = handle["y"] + handle["height"] / 2
    dy = 36 if y < page.viewport_size["height"] - 45 else -36
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x, y + dy, steps=6)
    page.mouse.up()
    settled(page)
    moved = geometry()
    no_overlap(moved)
    assert abs(moved[0]["y"] - previous[0]["y"]) > 5, (previous, moved)
    survivor = panel.locator("#" + moved[1]["id"])
    survivor_y = moved[1]["y"]
    upper.get_by_role("button", name="Close", exact=True).click()
    expect(cards).to_have_count(1)
    expect(survivor).to_be_visible()
    settled(page)
    assert abs(survivor.evaluate("(c)=>c.getBoundingClientRect().top+scrollY") - survivor_y) <= 2
    survivor.get_by_role("button", name="Close", exact=True).click()
    expect(panel).to_have_attribute("aria-hidden", "true")
    print(f"PASS {tag}: multi-card sidebar, independent launchers, bounded push, pointer drag and independent close", flush=True)


def exercise_commentary_drag(page):
    panel = page.locator(".pe-commentary-panel")
    grip = page.get_by_role("button", name="Move commentary")
    expect(grip).to_be_visible()
    start = panel.bounding_box()
    handle = grip.bounding_box()
    assert start and handle
    proof = page.locator(".proof-explorer-stage .pe-tree")
    # Even before a manual override, the camera must not shove the card.
    page.get_by_role("button", name="Zoom in").click()
    settled(page)
    untouched = panel.bounding_box()
    assert untouched and abs(untouched["x"] - start["x"]) < 2 and abs(untouched["y"] - start["y"]) < 2, "Zoom displaced the automatic card"
    page.get_by_role("button", name="Zoom out").click()
    settled(page)
    tree_before = proof.bounding_box()
    # Use the actual pointer events; verify both the new card position and
    # independence from proof movement.
    page.mouse.move(handle["x"] + handle["width"] / 2, handle["y"] + handle["height"] / 2)
    page.mouse.down()
    page.mouse.move(handle["x"] + handle["width"] / 2 + 28, handle["y"] + handle["height"] / 2 + 20, steps=6)
    page.mouse.up()
    moved = panel.bounding_box()
    assert moved and (abs(moved["x"] - start["x"]) > 5 or abs(moved["y"] - start["y"]) > 5), (start, moved)
    after = proof.bounding_box()
    assert tree_before and after and abs(tree_before["x"] - after["x"]) < 2 and abs(tree_before["y"] - after["y"]) < 2, "Dragging the note moved the proof"
    page.get_by_role("button", name="Zoom in").click()
    settled(page)
    pinned = panel.bounding_box()
    assert pinned and abs(pinned["x"] - moved["x"]) < 2 and abs(pinned["y"] - moved["y"]) < 2, "Zoom displaced the manually placed card"
    page.get_by_role("button", name="Zoom out").click()
    settled(page)
    grip.focus()
    grip.press("Home")
    settled(page)
    print("PASS independent commentary drag, zoom persistence, automatic placement reset", flush=True)


def exercise_guide(page, base, mi_page, shots, tag):
    page.goto(proof_url(base, mi_page, "mutual-inclusion", guide=True), wait_until="domcontentloaded")
    wait_ready(page)
    initial = signature(page)
    note(page, 1)
    expect(highlighted(page)).to_have_count(1)
    expect(page.get_by_role("button", name="Previous note", include_hidden=True)).to_be_hidden()
    # The opening must retain its symmetry after the toolbar, inline
    # MathJax and the note have reached their final rendered dimensions.
    # Wait for the actual geometry, not an arbitrary animation delay.
    page.wait_for_function("""() => {
        const c=document.querySelector('.pe-commentary-panel')?.getBoundingClientRect();
        const t=document.querySelector('.proof-explorer-stage .pe-tree')?.getBoundingClientRect();
        const v=document.querySelector('.proof-explorer-viewport')?.getBoundingClientRect();
        return c&&t&&v&&Math.abs((c.left+c.right-t.left-t.right)/2)<=2 &&
          Math.abs((t.left+t.right-v.left-v.right)/2)<=2 &&
          Math.abs(c.top-t.bottom-44)<=2 && c.bottom<=v.bottom-12 &&
          Math.abs(document.querySelector('.proof-explorer-stage').proofExplorerGetView().scale-1.45)<=.02;
    }""", timeout=10000)
    settled(page)
    opening_panel = page.locator(".pe-commentary-panel")
    opening_tree = page.locator(".proof-explorer-stage .pe-tree")
    viewport = page.locator(".proof-explorer-viewport")
    geometry = [locator.bounding_box() for locator in (opening_panel, opening_tree, viewport)]
    panel_box, tree_box, view_box = geometry
    assert all(geometry), geometry
    assert abs(panel_box["x"]+panel_box["width"]/2-tree_box["x"]-tree_box["width"]/2)<=2, geometry
    assert abs(tree_box["x"]+tree_box["width"]/2-view_box["x"]-view_box["width"]/2)<=2, geometry
    assert abs(panel_box["y"]-tree_box["y"]-tree_box["height"]-44)<=2, geometry
    scale = page.locator(".proof-explorer-stage").evaluate("(e)=>e.proofExplorerGetView().scale")
    assert abs(scale - 1.45) <= .02, f"Opening zoom reset: {scale}; final geometry: {geometry}"
    paragraphs=opening_panel.locator(".pe-commentary-step:not([hidden]) .pe-commentary-body p")
    expect(paragraphs).to_have_count(1)
    expect(paragraphs.first).to_be_visible()
    expect(paragraphs.first).not_to_contain_text("at your own pace")
    grip = opening_panel.get_by_role("button", name="Move commentary")
    grip_box = grip.bounding_box()
    first_text = paragraphs.first.bounding_box()
    assert grip_box and first_text
    assert first_text["y"] - grip_box["y"] - grip_box["height"] >= 12, (grip_box, first_text)
    for paragraph in paragraphs.all():
        assert paragraph.evaluate("(e)=>getComputedStyle(e).textAlign")=="justify"
        assert paragraph.evaluate("(e)=>parseFloat(getComputedStyle(e).lineHeight)/parseFloat(getComputedStyle(e).fontSize)")>=1.73
    screenshot(page, shots, tag + "-01")
    # Observe the real Web Animations calls without changing their timing
    # or the proof DOM. A correct final tree alone does not test the reveal.
    page.evaluate("""() => {
        const original=Element.prototype.animate;
        window.__proofRevealEffects={moves:0,reveals:0,outlines:0};
        Element.prototype.animate=function(frames,options){
            if(Array.isArray(frames)&&this.matches('.pe-tree mjx-container')){
                if(frames.some(f=>f.transform?.includes('translate(')))window.__proofRevealEffects.moves++;
                if(frames.some(f=>f.filter?.includes('drop-shadow(')))window.__proofRevealEffects.reveals++;
            }
            if(Array.isArray(frames)&&this.matches('.pe-tree .pe-node')&&frames.some(f=>f.outline))
                window.__proofRevealEffects.outlines++;
            return original.call(this,frames,options);
        };
    }""")
    click_expansion(page, highlighted(page).first)
    note(page, 2)
    effects=page.evaluate("window.__proofRevealEffects")
    assert effects["moves"] >= 1 and effects["reveals"] >= 1 and effects["outlines"] == 0, effects
    print(f"PASS {tag}: continuous proof reveal {effects}", flush=True)
    expanded = signature(page)
    assert len(expanded) > len(initial), "MI must directly reveal the proof of Antisymmetry"
    expect(page.locator('.proof-explorer-stage .pe-node[data-pe-anchor="mi-subclass-left"]')).to_have_count(1)
    expect(highlighted(page)).to_have_count(1)
    assert page.locator(".proof-explorer-stage .pe-tree").inner_text().count("∧") == 0, "Conjunction detour reappeared"
    side_geometry = page.evaluate("""() => {
        const c=document.querySelector('.pe-commentary-panel').getBoundingClientRect();
        const t=document.querySelector('.proof-explorer-stage .pe-tree').getBoundingClientRect();
        const v=document.querySelector('.proof-explorer-viewport').getBoundingClientRect();
        return {fits:t.width+c.width+28<=v.width-40 && Math.max(t.height,c.height)<=v.height-40,
                gap:t.left-c.right, dy:(c.top+c.bottom-t.top-t.bottom)/2,
                centerError:(t.top+t.bottom-v.top-v.bottom)/2};
    }""")
    if side_geometry["fits"]:
        assert abs(side_geometry["gap"]-28)<=2, side_geometry
        assert abs(side_geometry["dy"])<=2, side_geometry
        assert abs(side_geometry["centerError"])<=2, side_geometry
    screenshot(page, shots, tag + "-02")
    # The larger first expansion can legitimately dock its note on a
    # compact desktop. A docked card deliberately has no drag handle.
    # Still exercise drag at every desktop size, using the opening
    # floating card after the full guide if this note is docked.
    docked = "pe-commentary-docked" in (opening_panel.get_attribute("class") or "").split()
    if docked:
        expect(opening_panel).to_be_visible()
        expect(opening_panel.get_by_role("button", name="Move commentary", include_hidden=True)).to_be_hidden()
        bounds = opening_panel.bounding_box()
        assert bounds and bounds["x"] >= -1 and bounds["x"] + bounds["width"] <= page.viewport_size["width"] + 1, bounds
        print(f"PASS {tag}: expanded note uses bounded docked fallback", flush=True)
    else:
        exercise_commentary_drag(page)
    click_expansion(page, highlighted(page).first)
    note(page, 3)
    expect(highlighted(page)).to_have_count(1)
    side_geometry = page.evaluate("""() => {
        const c=document.querySelector('.pe-commentary-panel').getBoundingClientRect();
        const t=document.querySelector('.proof-explorer-stage .pe-tree').getBoundingClientRect();
        const v=document.querySelector('.proof-explorer-viewport').getBoundingClientRect();
        return {fits:t.width+c.width+28<=v.width-40 && Math.max(t.height,c.height)<=v.height-40,
                gap:t.left-c.right, dy:(c.top+c.bottom-t.top-t.bottom)/2,
                centerError:(t.top+t.bottom-v.top-v.bottom)/2};
    }""")
    if side_geometry["fits"]:
        assert abs(side_geometry["gap"]-28)<=2, side_geometry
        assert abs(side_geometry["dy"])<=2, side_geometry
        assert abs(side_geometry["centerError"])<=2, side_geometry
    screenshot(page, shots, tag + "-03")
    click_expansion(page, highlighted(page).first)
    note(page, 4)
    expect(deps(page)).to_have_class(re.compile("pe-commentary-deps"))
    foundation = page.locator(".pe-foundation-strip .is-used").all_text_contents()
    assert foundation == ["A₁"], foundation
    # The dependency note remains near its toolbar button, but must never
    # cover the fully expanded proof in the initial guided composition.
    dep_geometry = page.evaluate("""() => {
        const c=document.querySelector('.pe-commentary-panel').getBoundingClientRect();
        const t=document.querySelector('.proof-explorer-stage .pe-tree').getBoundingClientRect();
        const v=document.querySelector('.proof-explorer-viewport').getBoundingClientRect();
        const button=document.querySelector('button[aria-label="Toggle theorem dependencies"]').getBoundingClientRect();
        const docked=document.querySelector('.pe-commentary-panel').classList.contains('pe-commentary-docked');
        const gap=Math.max(c.left-t.right,t.left-c.right,c.top-t.bottom,t.top-c.bottom);
        const L=v.left+20,R=v.right-20,T=v.top+20,B=v.bottom-20;
        const cx=(L+R)/2,cy=(T+B)/2,w=t.width,h=t.height;
        const regions=[{l:L,r:c.left-28,t:T,b:B},{l:L,r:R,t:c.bottom+28,b:B},
                       {l:L,r:R,t:T,b:c.top-28},{l:c.right+28,r:R,t:T,b:B}];
        const positions=regions.filter(a=>a.r-a.l>=w-1 && a.b-a.t>=h-1 &&
                         a.r-a.l>=240 && a.b-a.t>=120).map(a=>{
          const x=Math.max(a.l,Math.min(a.r-w,cx-w/2));
          const y=Math.max(a.t,Math.min(a.b-h,cy-h/2));
          return [Math.abs(x+w/2-cx),Math.abs(y+h/2-cy)];
        }).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
        return {docked,gap,right:button.right-c.right,
                top:t.top-v.top,bottom:v.bottom-t.bottom,left:t.left-v.left,
                proofRight:v.right-t.right,noteTop:c.top-v.top,noteBottom:v.bottom-c.bottom,
                dx:Math.abs((t.left+t.right)/2-cx),dy:Math.abs((t.top+t.bottom)/2-cy),
                best:positions[0]||null};
    }""")
    assert not dep_geometry["docked"], dep_geometry
    assert dep_geometry["gap"] >= 26 and abs(dep_geometry["right"]) <= 2, dep_geometry
    assert min(dep_geometry["top"], dep_geometry["bottom"], dep_geometry["left"],
               dep_geometry["proofRight"], dep_geometry["noteTop"], dep_geometry["noteBottom"]) >= 18, dep_geometry
    assert dep_geometry["best"] is not None, dep_geometry
    assert dep_geometry["dx"] <= dep_geometry["best"][0] + 3, dep_geometry
    screenshot(page, shots, tag + "-04")
    deps(page).click()
    note(page, 5)
    expect(page.locator(".pe-dependency-panel")).to_be_visible()
    expect(page.locator(".pe-dependency-panel .pe-commentary-completion")).to_be_visible()
    expect(page.locator(".pe-commentary-completion .pe-commentary-step:not([hidden])")).to_contain_text("at your own pace")
    expect(page.locator(".pe-commentary-completion .pe-commentary-step:not([hidden])")).to_contain_text("dragging the grip")
    expect(page.locator(".pe-dependency-tree")).to_contain_text("Extensionality")
    expect(page.locator(".pe-dependency-tree")).to_contain_text("Antisymmetry")
    screenshot(page, shots, tag + "-05")
    # Back restores the dependency instruction, then the earlier proof.
    page.get_by_role("button", name="Previous note").click()
    note(page, 4)
    expect(deps(page)).to_have_attribute("aria-expanded", "false")
    page.get_by_role("button", name="Previous note").click()
    note(page, 3)
    expect(highlighted(page)).to_have_count(1)
    click_expansion(page, highlighted(page).first)
    note(page, 4)
    deps(page).click()
    note(page, 5)
    page.get_by_role("button", name="Finish introduction").click()
    expect(page.locator(".pe-commentary-panel")).to_be_hidden()
    expect(page.locator(".pe-dependency-panel")).to_be_hidden()
    page.wait_for_function("""() => {
        const s=document.querySelector('.proof-explorer-stage');
        const t=s?.querySelector('.pe-tree')?.getBoundingClientRect();
        const v=document.querySelector('.proof-explorer-viewport')?.getBoundingClientRect();
        return s&&t&&v&&!s.dataset.peGuideCamera&&
            Math.abs((t.left+t.right-v.left-v.right)/2)<3&&
            Math.abs((t.top+t.bottom-v.top-v.bottom)/2)<3&&
            t.width<=v.width-40&&t.height<=v.height-40;
    }""", timeout=10000)
    screenshot(page, shots, tag + "-complete")
    assert page.locator(".pe-foundation-strip .is-used").all_text_contents() == foundation
    # Use the actual toolbar controls, not synthetic proof-state mutations.
    page.get_by_role("button", name="Contract all rules").click()
    expect(page.locator(".proof-explorer-stage")).not_to_have_attribute("data-pe-history-depth", "0")
    page.wait_for_function("() => document.querySelectorAll('.pe-tree .pe-node').length === " + str(len(initial)))
    settled(page)
    assert signature(page) == initial, "Contract all did not restore original structure"
    page.get_by_role("button", name="Expand all rules").click()
    expect(page.get_by_role("button", name="Expand all rules")).to_be_disabled(timeout=60000)
    # Expand All initially disables itself; wait for its actual committed state.
    page.wait_for_function("() => document.querySelectorAll('.pe-tree .pe-node').length > " + str(len(initial)), timeout=60000)
    settled(page)
    expect(links(page)).to_have_count(0)
    page.get_by_role("button", name="Undo expansion").click()
    page.wait_for_function("() => document.querySelectorAll('.pe-tree .pe-node').length === " + str(len(initial)))
    settled(page)
    assert signature(page) == initial, "Undo did not reverse the bulk operation"
    if docked:
        page.goto(proof_url(base, mi_page, "mutual-inclusion", guide=True), wait_until="domcontentloaded")
        wait_ready(page)
        note(page, 1)
        expect(opening_panel).not_to_have_class(re.compile(r"\bpe-commentary-docked\b"))
        exercise_commentary_drag(page)
    print(f"PASS {tag}: full introduction, backward navigation, dependencies, contract/expand/undo", flush=True)


def exercise_proof(page, base, proof, record):
    page.goto(proof_url(base, record["page"], proof), wait_until="domcontentloaded")
    wait_ready(page)
    check_geometry(page)
    before = signature(page)
    assert before, f"{proof}: empty rendered tree"
    page.get_by_role("button", name="Fit proof to window").click()
    check_geometry(page)
    # A proof need not have an expandable inference. Where it does, verify
    # a real click and undo. Fit keeps the chosen control in the viewport.
    if links(page).count():
        old = page.locator(".proof-explorer-stage").get_attribute("data-pe-history-depth")
        click_expansion(page, links(page).first)
        page.get_by_role("button", name="Undo expansion").click()
        expect(page.locator(".proof-explorer-stage")).to_have_attribute("data-pe-history-depth", old, timeout=60000)
        settled(page)
        assert signature(page) == before, f"{proof}: Undo changed original tree"
    print(f"PASS authored proof {proof}", flush=True)


def exercise_corpus_batch(browser_name, base, records, shots):
    # A Playwright instance is thread-affine. Each worker owns its own
    # instance, browser, context and pages; only the static HTTP server is
    # shared. This avoids concurrent use of the same proof/viewer state.
    failures = []
    with sync_playwright() as pw:
        browser = getattr(pw, browser_name).launch()
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
        try:
            for proof, record in records:
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                try:
                    exercise_proof(page, base, proof, record)
                    assert not errors, errors
                except Exception as exc:
                    failures.append(f"{proof}: {exc}")
                    screenshot(page, shots, re.sub(r"[^a-zA-Z0-9_-]", "-", proof) + "-failure")
                finally:
                    page.close()
        finally:
            ctx.close()
            browser.close()
    return failures


def corpus_batches(manifest, workers):
    records = sorted(manifest.items())
    return [records[i::workers] for i in range(workers) if records[i::workers]]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--site", type=Path, default=Path("site"))
    parser.add_argument("--manifest", type=Path, default=Path("staging-coverage.json"))
    parser.add_argument("--browser", choices=("chromium", "firefox"), default="chromium")
    parser.add_argument("--screenshots", type=Path, default=Path("browser-test-results"))
    parser.add_argument("--all-proofs", action="store_true")
    parser.add_argument("--corpus-workers", type=int, default=2,
                        help="Maximum independent headless workers for the authored-proof corpus (1 for serial).")
    parser.add_argument("--landing-only", action="store_true",
                        help="Check homepage, contents and About without exercising the proof engine.")
    parser.add_argument("--layout-only", action="store_true",
                        help="Check shared layout at all viewports and exercise the guide once, without the full corpus.")
    args = parser.parse_args()
    if sum((args.landing_only, args.layout_only, args.all_proofs)) > 1:
        parser.error("--landing-only, --layout-only and --all-proofs are mutually exclusive")
    if not 1 <= args.corpus_workers <= 2:
        parser.error("--corpus-workers must be 1 or 2")
    site = args.site.resolve()
    manifest = json.loads(args.manifest.read_text(encoding="utf-8"))
    assert "mutual-inclusion" in manifest and (site / "index.html").is_file()
    handler = functools.partial(QuietServer, directory=str(site))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.server_port}"
    failures = []
    try:
        with sync_playwright() as pw:
            browser = getattr(pw, args.browser).launch()
            # Disable animation only in corpus checks; test the actual animated
            # guide at a desktop viewport first.
            for width, height in ((1440, 900), (1100, 800)):
                ctx = browser.new_context(viewport={"width": width, "height": height})
                page = ctx.new_page()
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                tag = f"{args.browser}-{width}"
                try:
                    exercise_landing(page, base, manifest["mutual-inclusion"]["page"], args.screenshots, tag)
                    if not args.landing_only:
                        exercise_inline_math_typography(page, base, manifest["mutual-inclusion"]["page"], tag)
                        exercise_standalone_launchers(page, base, manifest["mutual-inclusion"]["page"], tag)
                        if width >= 1360:
                            exercise_context_placement(page, base, tag)
                            exercise_subclass_placement(page, base, tag)
                            exercise_context_workspace(page, base, manifest["mutual-inclusion"]["page"], args.screenshots, tag)
                        # Shared reading CSS still gets one complete interactive
                        # guide per engine; avoid repeating it at the second
                        # desktop width unless proof behavior may have changed.
                        if not args.layout_only or width >= 1360:
                            exercise_guide(page, base, manifest["mutual-inclusion"]["page"], args.screenshots, tag)
                    assert not errors, errors
                except Exception as exc:
                    failures.append(f"{tag}: {exc}")
                    screenshot(page, args.screenshots, tag + "-failure")
                finally:
                    ctx.close()
            if not args.landing_only:
                # A narrow screen must render a usable note without requiring a
                # side-by-side composition that is geometrically impossible.
                ctx = browser.new_context(viewport={"width": 430, "height": 900}, reduced_motion="reduce")
                page = ctx.new_page()
                try:
                    page.goto(proof_url(base, manifest["mutual-inclusion"]["page"], "mutual-inclusion", True))
                    wait_ready(page)
                    note(page, 1)
                    bounds = page.locator(".pe-commentary-panel").bounding_box()
                    assert bounds and bounds["x"] >= -1 and bounds["x"] + bounds["width"] <= 431, bounds
                    screenshot(page, args.screenshots, args.browser + "-narrow")
                    print("PASS narrow viewport fallback", flush=True)
                except Exception as exc:
                    failures.append(f"narrow: {exc}")
                    screenshot(page, args.screenshots, args.browser + "-narrow-failure")
                finally:
                    ctx.close()
            browser.close()
        if args.all_proofs:
            # Keep animation-sensitive guide checks serial and isolate them
            # from corpus activity. Only the independent proof pages run in
            # parallel, with a conservative two-worker cap.
            cpus = len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else (os.cpu_count() or 1)
            workers = min(args.corpus_workers, max(1, cpus))
            batches = corpus_batches(manifest, workers)
            assert sum(map(len, batches)) == len(manifest), "corpus coverage lost"
            assert {proof for batch in batches for proof, _ in batch} == set(manifest), "corpus coverage mismatch"
            started = time.monotonic()
            with ThreadPoolExecutor(max_workers=workers) as pool:
                futures = [pool.submit(exercise_corpus_batch, args.browser, base, batch, args.screenshots)
                           for batch in batches]
                for future in futures:
                    failures.extend(future.result())
            print(f"CORPUS TIMING: {len(manifest)} proofs, {len(batches)} workers, {time.monotonic()-started:.1f}s",
                  flush=True)
    finally:
        server.shutdown()
        server.server_close()
    if failures:
        for failure in failures:
            print("FAIL:", failure, flush=True)
        raise SystemExit(1)
    print("All requested browser regressions passed.", flush=True)


if __name__ == "__main__":
    main()
