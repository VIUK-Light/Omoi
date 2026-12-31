async function finishTeacherGuide(page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '授業の進め方を見る' }).click();
  await dialog.getByRole('button', { name: '授業の準備へ' }).click();
}

async function openTeacherDashboard(page) {
  await page.locator('[data-student-role="teacher"]').click();
  await finishTeacherGuide(page);
}

async function finishCategoryGuide(page) {
  await page.getByRole('dialog', { name: '問いの選び方' }).getByRole('button', { name: '問いを選ぶ' }).click();
}

async function finishLevelGuide(page) {
  await page.getByRole('dialog', { name: '話の深さについて' }).getByRole('button', { name: '深さを選ぶ' }).click();
}

async function openStudentSettings(page) {
  await page.locator('[data-student-role="student"]').click();
  await page.getByRole('dialog', { name: '学校での使い方' }).getByRole('button', { name: '設定へ進む' }).click();
}

module.exports = { finishTeacherGuide, openTeacherDashboard, finishCategoryGuide, finishLevelGuide, openStudentSettings };
