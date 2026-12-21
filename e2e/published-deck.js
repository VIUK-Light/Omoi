// Totals for flow tests follow the published deck. The source count and review
// inventory are checked separately by verify-v3-review.mjs.
const { changes, applyLevel } = require('../スクリプト/published-questions.js');
const patches = changes(require('../データ/質問/workspace.json'));
module.exports = [2, 3, 4].flatMap(level => {
    const rows = require('../データ/質問/level' + level + '.json');
    return applyLevel(rows, level, patches).questions;
});
