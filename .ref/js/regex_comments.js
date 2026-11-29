export function cleanCPPWithRegex(code) {
  // 這個正規表達式包含了 4 個分支（用 | 隔開）：
  // 分支 1 & 2：雙引號字串 / 單引號字串（包含跳脫字元 \' 或 \"）
  // 分支 3：多行註解 /* ... */
  // 分支 4：單行註解 // ...
  const regex = /("(?:[^"\\]|\\.)*")|('(?:[^'\\]|\\.)*')|(\/\*[\s\S]*?\*\/)|(\/\/.*$)/gm;

  return code.replace(regex, (match, doubleStr, singleStr, blockComment, lineComment) => {
    // 如果比對到的是雙引號或單引號字串（group 1 或 group 2）
    if (doubleStr || singleStr) {
      return match; // 👑 原封不動保留！絕對不刪除
    }
    
    // 如果比對到的是註解（group 3 或 group 4）
    return ''; // 🗑️ 直接清空刪除！
  }).trim();
}