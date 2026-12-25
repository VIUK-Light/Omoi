async function finishWelcome(page) {
  const dialog = page.getByRole('dialog');
  for (const name of ['次へ', 'ホームへ進む']) {
    await dialog.getByRole('button', { name }).click();
  }
}

module.exports = { finishWelcome };
