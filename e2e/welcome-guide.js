async function finishWelcome(page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '次へ' }).click();
  await dialog.getByRole('button', { name: 'ホームへ進む' }).click();
}

async function finishTeacherGuide(page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '授業の進め方を見る' }).click();
  await dialog.getByRole('button', { name: '授業の準備へ' }).click();
}

async function openTeacherDashboard(page) {
  await page.locator('[data-student-role="teacher"]').click();
  await finishTeacherGuide(page);
}

module.exports = { finishWelcome, finishTeacherGuide, openTeacherDashboard };
