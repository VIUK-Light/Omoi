async function finishWelcome(page) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '次へ' }).click();
  await dialog.getByRole('button', { name: 'つかってみる' }).click();
}

module.exports = { finishWelcome };
