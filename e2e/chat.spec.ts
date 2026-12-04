import { expect, test, type Browser, type Page } from '@playwright/test';

async function join(browser: Browser, name: string, colorScheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 760 }, colorScheme })).newPage();
  await page.goto('/');
  await page.getByLabel('Takma ad').fill(name);
  await page.getByRole('button', { name: 'Devam et' }).click();
  await expect(page.getByRole('heading', { name: '#genel' })).toBeVisible();
  return page;
}

test('two people chat in real time with presence, typing and unread counts', async ({ browser }) => {
  const ali = await join(browser, 'Ali');
  const ayse = await join(browser, 'Ayşe');

  await expect(ali.getByRole('complementary', { name: 'Çevrimiçi' })).toContainText('Ayşe');

  await ayse.getByRole('textbox', { name: 'Mesaj' }).pressSequentially('Selam', { delay: 20 });
  await expect(ali.getByText('Ayşe yazıyor…')).toBeVisible();
  await ayse.getByRole('textbox', { name: 'Mesaj' }).press('Enter');
  await expect(ali.getByText('Selam', { exact: true })).toBeVisible();
  await expect(ali.getByText('Ayşe yazıyor…')).toBeHidden();

  await ali
    .getByRole('textbox', { name: 'Mesaj' })
    .fill('Merhaba Ayşe! Proje linki: https://github.com/yusuftopal-eng');
  await ali.getByRole('textbox', { name: 'Mesaj' }).press('Enter');
  await expect(ayse.getByRole('link', { name: 'https://github.com/yusuftopal-eng' })).toBeVisible();

  await ayse.getByRole('textbox', { name: 'Mesaj' }).fill('Süper, yarın bakarım.\nWebSocket kısmı nasıl çalışıyor?');
  await ayse.getByRole('textbox', { name: 'Mesaj' }).press('Enter');
  await ali
    .getByRole('textbox', { name: 'Mesaj' })
    .fill('Fastify + ws; mesajlar SQLite’ta, bağlantı koparsa kaldığı yerden devam ediyor.');
  await ali.getByRole('textbox', { name: 'Mesaj' }).press('Enter');

  // A message in a room Ali has visited but is not looking at shows up as an unread badge.
  await ali.getByRole('button', { name: '#yazilim' }).click();
  await ali.getByRole('button', { name: '#genel' }).click();
  await ayse.getByRole('button', { name: '#yazilim' }).click();
  await ayse.getByRole('textbox', { name: 'Mesaj' }).fill('Bu oda kod konuşmak için 👩‍💻');
  await ayse.getByRole('textbox', { name: 'Mesaj' }).press('Enter');
  await expect(ali.getByLabel('1 okunmamış')).toBeVisible();
  await ayse.getByRole('button', { name: '#genel' }).click();
  await ayse.getByRole('textbox', { name: 'Mesaj' }).pressSequentially('Tamam', { delay: 30 });
  await expect(ali.getByText('Ayşe yazıyor…')).toBeVisible();

  await ali.screenshot({ path: 'docs/chat-light.png' });

  // History survives a reload.
  await ali.reload();
  await expect(ali.getByText('Selam', { exact: true })).toBeVisible();
});

test('rejects invalid names and works in dark mode on a phone', async ({ browser }) => {
  const page = await (
    await browser.newContext({ viewport: { width: 390, height: 760 }, colorScheme: 'dark' })
  ).newPage();
  await page.goto('/');
  await page.getByLabel('Takma ad').fill('<b>');
  await page.getByRole('button', { name: 'Devam et' }).click();
  await expect(page.getByRole('alert')).toContainText('yalnızca harf');
  await page.getByLabel('Takma ad').fill('Mobil Kullanıcı');
  await page.getByRole('button', { name: 'Devam et' }).click();
  await expect(page.getByText('Selam', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'docs/chat-mobile-dark.png' });
});
