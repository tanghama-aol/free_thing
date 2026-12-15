import json
from pathlib import Path
from tempfile import gettempdir
from playwright.sync_api import sync_playwright

artifacts = Path(gettempdir()) / 'free-thing-preview'
artifacts.mkdir(exist_ok=True)

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width': 1440, 'height': 1100}, device_scale_factor=1)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://localhost:5173', wait_until='domcontentloaded')
    page.wait_for_selector('.resource-card')
    page.screenshot(path=str(artifacts / 'desktop.png'), full_page=True)
    print('TITLE', page.title())
    print('DESKTOP_CARDS', page.locator('.resource-card').count())
    print('OVERFLOW', page.evaluate('document.documentElement.scrollWidth > innerWidth'))
    page.get_by_role('searchbox').fill('Gemini')
    print('SEARCH', page.locator('#result-count').inner_text())
    page.get_by_role('searchbox').fill('zzzz-no-resource')
    print('EMPTY', page.locator('#empty-state').is_visible())
    page.get_by_role('searchbox').fill('')
    page.locator('[data-open="gemini-colab"]').first.click()
    page.locator('.detail-steps').wait_for()
    print('DIALOG', page.locator('#detail-title').inner_text())
    print('STEPS', page.locator('.detail-steps li').count())
    print('VIDEO_LINK', 'youtube.com/watch' in page.locator('.video-preview').get_attribute('href'))
    page.screenshot(path=str(artifacts / 'detail.png'), full_page=False)
    page.locator('[data-rating="5"]').click()
    page.locator('textarea[name="message"]').fill('使用了 Colab 笔记本中的 Gemini 助手，生成和解释 Python 代码的流程很好上手。')
    page.get_by_role('button', name='发布评论').click()
    page.get_by_text('评论已保存，谢谢你分享体验').wait_for()
    print('REVIEW_POSTED', page.request.get('http://localhost:5173/api/reviews?itemId=gemini-colab').json().__len__())
    page.reload(wait_until='domcontentloaded')
    page.locator('[data-open="gemini-colab"]').first.click()
    page.locator('.review-entry').filter(has_text='使用了 Colab 笔记本中的 Gemini 助手').first.wait_for()
    print('REVIEW_PERSISTED', page.locator('.review-entry').count())
    page.locator('#dialog-close').click()
    page.set_viewport_size({'width': 390, 'height': 844})
    page.screenshot(path=str(artifacts / 'mobile.png'), full_page=True)
    print('MOBILE_OVERFLOW', page.evaluate('document.documentElement.scrollWidth > innerWidth'))
    page.locator('#search').fill('Gemini')
    print('MOBILE_SEARCH', page.locator('#result-count').inner_text())
    print('ERRORS', json.dumps(errors))
    browser.close()
