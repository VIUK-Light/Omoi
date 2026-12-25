async function finishWelcome(page) {
  const dialog = page.getByRole('dialog');
  for (const name of ['二人の回答例を読む', 'ホームへ進む']) {
    await dialog.getByRole('button', { name }).click();
  }
}

module.exports = { finishWelcome };
