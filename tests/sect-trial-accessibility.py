"""Actual Chrome acceptance: python3 tests/sect-trial-accessibility.py URL [WIDTH ...].
Requires Python Playwright and installed Google Chrome. Uses an isolated guest context;
no account, server writes, or changes to the user's browser profile. Default: 320/375/1280.
"""
import json
import os
from pathlib import Path
import re
import sys
from playwright.sync_api import sync_playwright, expect

KEY = 'moyushuang:sect:guest'
FIXTURE = {
    'version': 1, 'revision': 3, 'materials': 200,
    'buildings': {'spring': 0, 'tree': 0, 'array': 0}, 'artifacts': [],
    'market': [{'id': f'market:0:{i}', 'definitionId': item} for i, item in enumerate(['ironSword', 'jadePendant', 'flamePearl'])],
    'seats': [{'id': i, 'disciple': {'id': str(i), 'name': name, 'role': 'sword', 'realm': 0, 'branch': 0},
               'candidates': [], 'refreshed': False}
              for i, name in enumerate(['沈清越', '柳问舟', '顾明霜', '苏长岚'], 1)],
    'battle': None, 'lastResult': None, 'settledBattleIds': [],
}
CLOCK = """const every = window.setInterval.bind(window), cancel = window.clearInterval.bind(window);
const ticks = new Map(); let index = -10;
window.setInterval = (fn, delay, ...args) => {
  if (delay !== 100) return every(fn, delay, ...args);
  const id = index--; ticks.set(id, () => fn(...args)); return id;
};
window.clearInterval = id => { if (!ticks.delete(id)) cancel(id) };
window.runTrialTicks = n => { for (let i=0; i<n; i++) for (const fn of ticks.values()) fn() };"""


def check(browser, url, width):
    context = browser.new_context(viewport={'width': width, 'height': 900},
                                  is_mobile=width < 600, has_touch=width < 600, reduced_motion='reduce')
    page = context.new_page()
    page.set_default_timeout(8000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.add_init_script(CLOCK)
    page.goto(url)
    page.get_by_role('heading', name='山门守阵').wait_for()
    page.evaluate('(save) => localStorage.setItem("' + KEY + '", JSON.stringify(save))', FIXTURE)
    page.reload()
    btn = lambda name: page.get_by_role('button', name=name, exact=True)
    group = lambda name: page.get_by_role('group', name=name, exact=True)
    current = lambda: page.evaluate('JSON.parse(localStorage.getItem("' + KEY + '"))')

    def screenshot(name):
        folder = os.environ.get('SECT_SCREENSHOT_DIR')
        if folder:
            Path(folder).mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(Path(folder) / f'sect-accessibility-{name}-{width}.png'))

    def wait(code):
        page.wait_for_function('() => { const s = JSON.parse(localStorage.getItem("' + KEY + '")); return ' + code + ' }')

    def idle():
        expect(btn('重试并调整阵容')).to_be_enabled()

    def keyboard(control):
        expect(control).to_be_enabled()
        control.focus()
        expect(control).to_be_focused()
        page.keyboard.press('Enter')

    def action(control):
        revision = current()['revision']
        keyboard(control)
        wait(f's.revision > {revision}')
        idle()

    def pads(expected):
        wait('JSON.stringify(s.battle.snapshot.units.map(u => u.padId)) === ' + json.dumps(json.dumps(expected, separators=(',', ':'))))

    def deploy(index, pad):
        page.locator('button.sect-unit').nth(index).click()
        if width < 600:
            page.get_by_label('目标石台').select_option(str(pad))
        else:
            page.get_by_role('button', name=re.compile(f'^阵台{pad+1}，')).click()
        page.get_by_role('button', name=re.compile('确认布阵|确认替换')).click()

    def unobscured():
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'horizontal overflow'
        result = page.evaluate('''() => {
          const e = document.activeElement, r = e.getBoundingClientRect();
          const x = Math.max(0, Math.min(innerWidth - 1, r.x + r.width / 2));
          const y = r.y + r.height / 2, hit = document.elementFromPoint(x, y);
          return {ok: y >= 0 && y < innerHeight && (e === hit || e.contains(hit)),
                  control: e.outerHTML.slice(0, 180), y, hit: hit?.outerHTML.slice(0, 180)};
        }''')
        assert result['ok'], result

    def open_details(summary):
        summary.focus()
        page.keyboard.press('Enter')
        expect(summary.locator('..')).to_have_attribute('open', '')
        expect(summary).to_be_focused()
        unobscured()
        page.keyboard.press('Space')
        expect(summary.locator('..')).not_to_have_attribute('open', '')
        page.keyboard.press('Enter')

    def back_to_start(summary):
        summary.focus()
        for _ in range(120):
            page.keyboard.press('Shift+Tab')
            unobscured()
            if page.locator('.sect-wave-control').evaluate('(e) => e === document.activeElement'):
                return
        raise AssertionError('Start wave not reachable from details with keyboard')

    btn('进入试炼备战').click()
    idle()
    # A retry with no deployment must still have a stable focus destination.
    action(btn('重试并调整阵容'))
    expect(page.get_by_role('heading', name='试炼备战', exact=True)).to_be_focused()
    unobscured()
    for i, pad in enumerate([1, 8, 11]):
        deploy(i, pad)
    opening = [1, 8, 11, None]
    pads(opening)
    action(btn('保存方案一'))
    expect(btn('覆盖方案一')).to_be_focused()
    action(btn('保存方案二'))
    expect(btn('覆盖方案二')).to_be_focused()
    open_details(page.get_by_text('方案一详情', exact=True))
    open_details(page.get_by_text('方案二详情', exact=True))
    open_details(page.get_by_text('查看固定敌潮出场时间表', exact=True))
    screenshot('details')
    back_to_start(page.get_by_text('方案二详情', exact=True))
    deploy(3, 1)
    pads([None, 8, 11, 1])
    action(btn('应用方案一'))
    pads(opening)
    expect(btn('应用方案一')).to_be_focused()
    unobscured()
    assert page.locator('.sect-unit-settings').count() == 0, 'selection panel should reset'
    # The explicit pending action must not steal focus moved to another control.
    page.evaluate('''() => {
      const request = navigator.locks.request.bind(navigator.locks);
      navigator.locks.request = (...args) => new Promise(resolve => { window.releaseTrialWrite = () => resolve(request(...args)) });
      window.restoreTrialLocks = () => { navigator.locks.request = request };
    }''')
    keyboard(btn('应用方案二'))
    expect(btn('应用方案二')).to_be_disabled()
    summary = page.get_by_text('方案一详情', exact=True)
    summary.focus()
    page.evaluate('releaseTrialWrite(); restoreTrialLocks()')
    idle()
    expect(summary).to_be_focused()
    pads(opening)
    # Expanded viewport: Tab loops within it; Escape returns to the zoom trigger.
    keyboard(btn('放大战场'))
    dialog = page.get_by_role('dialog')
    expect(dialog).to_be_visible()
    controls = dialog.locator('summary, button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex="0"]').filter(visible=True)
    controls.last.focus()
    page.keyboard.press('Tab')
    expect(controls.first).to_be_focused()
    page.keyboard.press('Escape')
    expect(btn('放大战场')).to_be_focused()
    expect(dialog).to_have_count(0)
    keyboard(page.locator('.sect-wave-control'))
    wait("s.battle.snapshot.phase === 'battle'")
    expect(btn('暂停')).to_be_focused()
    action(btn('重试并调整阵容'))
    expect(page.locator('.sect-wave-control')).to_be_focused()
    pads(opening)
    keyboard(page.locator('.sect-wave-control'))
    wait("s.battle.snapshot.phase === 'battle'")
    expect(btn('暂停')).to_be_focused()
    page.evaluate('runTrialTicks(780)')
    wait("s.battle.snapshot.phase === 'won'")
    expect(page.get_by_role('heading', name='双路无漏', exact=True)).to_be_focused()
    action(btn('重试并调整阵容'))
    expect(page.locator('.sect-wave-control')).to_be_focused()
    pads(opening)
    deploy(3, 1)
    deploy(2, 10)
    comparison = page.get_by_role('region', name='上次试炼对照')
    expect(comparison.locator('[aria-live="polite"]')).to_contain_text('3 个石台')
    action(btn('恢复上次布阵'))
    pads(opening)
    expect(page.locator('.sect-wave-control')).to_be_focused()
    expect(comparison.locator('[aria-live="polite"]')).to_contain_text('与上次相同')
    screenshot('restored')
    # Produce real leaks rather than inventing a battle report.
    btn('返回宗门').click()
    wait('s.battle === null')
    snapshot = current()
    snapshot.pop('lastTrialResult', None)
    page.evaluate('(save) => localStorage.setItem("' + KEY + '", JSON.stringify(save))', snapshot)
    page.reload()
    btn('进入试炼备战').click()
    idle()
    deploy(0, 0)
    keyboard(page.locator('.sect-wave-control'))
    wait("s.battle.snapshot.phase === 'battle'")
    page.evaluate('runTrialTicks(1000)')
    wait("s.battle.snapshot.phase === 'lost' || s.battle.snapshot.phase === 'won'")
    expect(page.get_by_role('heading', name='试炼未通过', exact=True)).to_be_focused()
    leaks = page.locator('.sect-twin-leaks summary')
    open_details(leaks)
    screenshot('review')
    # The next controls remain reachable below a long expanded review.
    page.keyboard.press('Tab')
    expect(btn('重试并调整阵容')).to_be_focused()
    unobscured()
    action(btn('重试并调整阵容'))
    expect(page.locator('.sect-wave-control')).to_be_focused()
    open_details(page.locator('.sect-twin-comparison .sect-twin-leaks summary'))
    back_to_start(page.locator('.sect-twin-comparison .sect-twin-leaks summary'))
    # Final control at document bottom is reachable above mobile navigation.
    page.get_by_text('守山手册', exact=True).focus()
    page.keyboard.press('End')
    unobscured()
    keyboard(page.locator('.sect-wave-control'))
    wait("s.battle.snapshot.phase === 'battle'")
    page.evaluate('runTrialTicks(1000)')
    wait("s.battle.snapshot.phase === 'lost' || s.battle.snapshot.phase === 'won'")
    keyboard(btn('返回宗门'))
    wait('s.battle === null')
    expect(btn('进入试炼备战')).to_be_enabled()
    expect(btn('进入试炼备战')).to_be_focused()
    unobscured()
    assert current()['materials'] == FIXTURE['materials']
    assert not errors, errors
    context.close()
    print(f'PASS actual Chrome {width}px: save/apply/restore/retry focus, empty fallback, no focus theft, details keyboard, start/result/return phases, real leak review, zoom trap/Escape, scroll and mobile navigation')


if __name__ == '__main__':
    if len(sys.argv) < 2:
        raise SystemExit('Usage: python3 tests/sect-trial-accessibility.py URL [WIDTH ...]')
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome')
        for width in list(map(int, sys.argv[2:])) or [320, 375, 1280]:
            check(browser, sys.argv[1], width)
        browser.close()
