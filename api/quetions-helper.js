// import DB from './src/db.js';

/*
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  grades JSON NOT NULL
*/
//  { question: {title,description,grades:{total,rules:[]}}, submissions: [] }
(async () => {
  const tests = [
  {
    question: {
      title: "兩數相加",
      description: `
輸入兩個整數 a、b（-100000 <= a,b <= 100000），輸出 a+b，後接換行。
輸入範例：3 5
輸出範例：8
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取兩個整數：20 分",
          "B. 正確計算 a+b：40 分",
          "C. 正確輸出結果與格式：20 分",
          "D. 程式結構清楚、可編譯：20 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    cout << a + b << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "判斷奇偶數",
      description: `
輸入一個整數 n（-100000 <= n <= 100000），若為偶數輸出 Even，否則輸出 Odd。
輸入範例：7
輸出範例：Odd
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取 n：20 分",
          "B. 使用正確的奇偶判斷邏輯：40 分",
          "C. 依判斷輸出 Even 或 Odd：25 分",
          "D. 程式可編譯且結構清楚：15 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int main() {
    cout << "Hello World!" << endl;
    return 0;
}
`,
  },
  {
    question: {
      title: "三數最大值",
      description: `
輸入三個整數 a、b、c（各在 -1000 到 1000 之間），輸出三者最大值。
輸入範例：8 2 8
輸出範例：8
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取三個整數：15 分",
          "B. 正確處理大小與相等情況：55 分",
          "C. 正確輸出最大值：15 分",
          "D. 可讀性與避免不必要重複：15 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int main() {
    int a, b, c;
    cin >> a >> b >> c;
    int answer;
    if (a >= b) {
        if (a >= c) {
            answer = a;
        } else {
            answer = c;
        }
    } else {
        if (b >= c) {
            answer = b;
        } else {
            answer = c;
        }
    }
    int copy1 = answer;
    int copy2 = copy1;
    int copy3 = copy2;
    int copy4 = copy3;
    cout << copy4 << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "1 到 N 的總和",
      description: `
輸入整數 n（1 <= n <= 10000），輸出 1+2+...+n 的總和。
輸入範例：10
輸出範例：55
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取 n：15 分",
          "B. 具備對任意合法 n 計算總和的邏輯：55 分",
          "C. 正確輸出總和：20 分",
          "D. 程式可編譯、結構清楚：10 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int main() {
    int n;
    cin >> n;
    cout << 55 << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "判斷質數",
      description: `
輸入整數 n（1 <= n <= 100000），若 n 為質數輸出 Prime，否則輸出 Not Prime。
注意：1 不是質數。
輸入範例：1
輸出範例：Not Prime
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取 n：10 分",
          "B. 正確使用試除法判斷一般整數：45 分",
          "C. 正確處理 n=1、n=2 等邊界條件：30 分",
          "D. 輸出格式正確且程式可編譯：15 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int main() {
    int n;
    cin >> n;
    bool prime = true;
    for (int i = 2; i * i <= n; ++i) {
        if (n % i == 0) {
            prime = false;
            break;
        }
    }
    cout << (prime ? "Prime" : "Not Prime") << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "反轉字串",
      description: `
輸入一個不含空白、長度 1 到 100 的英文字串 s，輸出其反轉結果。
輸入範例：abcde
輸出範例：edcba
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取字串：15 分",
          "B. 反向走訪的演算法思路正確：35 分",
          "C. 正確輸出反轉字串：25 分",
          "D. C++ 語法正確、能成功編譯：25 分",
        ],
      },
    },
    code: `
#include <iostream>
#include <string>
using namespace std;
int main() {
    string s;
    cin >> s;
    for (int i = (int)s.size() - 1; i >= 0; --i) {
        cout << s[i]
    }
    cout << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "陣列最大值",
      description: `
輸入 n（1 <= n <= 100）與 n 個整數，輸出其中最大值。
本題明確要求：必須自行定義並呼叫函式 int findMax(const vector<int>& nums)。
輸入範例：5\n3 9 2 8 4
輸出範例：9
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取 n 與陣列：20 分",
          "B. 正確找出最大值（包含負數）：40 分",
          "C. 有依指定介面定義並呼叫 findMax 函式：30 分",
          "D. 正確輸出、可編譯：10 分",
        ],
      },
    },
    code: `
#include <iostream>
#include <vector>
using namespace std;
int main() {
    int n;
    cin >> n;
    vector<int> nums(n);
    for (int i = 0; i < n; ++i) cin >> nums[i];
    int mx = nums[0];
    for (int i = 1; i < n; ++i) {
        if (nums[i] > mx) mx = nums[i];
    }
    cout << mx << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "階乘",
      description: `
輸入整數 n（0 <= n <= 12），使用遞迴函式計算 n! 並輸出。
定義：0! = 1。
輸入範例：4
輸出範例：24
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取 n：10 分",
          "B. 正確建立遞迴關係 n * factorial(n-1)：30 分",
          "C. 正確設定終止條件並處理 0!：35 分",
          "D. 正確輸出且能安全終止：15 分",
          "E. 程式語法與結構：10 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int factorial(int n) {
    return n * factorial(n - 1);
}
int main() {
    int n;
    cin >> n;
    cout << factorial(n) << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "升冪排序",
      description: `
輸入 n（1 <= n <= 1000）與 n 個整數，請以升冪輸出全部整數，以單一空白分隔。
允許使用任意正確排序方法，但評分包含時間效率。
輸入範例：5\n4 1 3 2 5
輸出範例：1 2 3 4 5
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取陣列：15 分",
          "B. 排序結果正確：45 分",
          "C. 演算法時間效率（O(n log n) 或更好可拿滿）：25 分",
          "D. 正確輸出、可編譯且易讀：15 分",
        ],
      },
    },
    code: `
#include <iostream>
#include <vector>
using namespace std;
int main() {
    int n;
    cin >> n;
    vector<int> a(n);
    for (int i = 0; i < n; ++i) cin >> a[i];
    for (int i = 0; i < n; ++i) {
        for (int j = 0; j + 1 < n; ++j) {
            if (a[j] > a[j + 1]) {
                int t = a[j];
                a[j] = a[j + 1];
                a[j + 1] = t;
            }
        }
    }
    for (int i = 0; i < n; ++i) {
        if (i) cout << ' ';
        cout << a[i];
    }
    cout << '\n';
    return 0;
}
`,
  },
  {
    question: {
      title: "最大公因數",
      description: `
輸入兩個正整數 a、b（1 <= a,b <= 10000），輸出最大公因數 GCD。
允許使用任何正確方法，不強制使用輾轉相除法。
輸入範例：18 24
輸出範例：6
`,
      grades: {
        total: 100,
        rules: [
          "A. 正確讀取兩個正整數：15 分",
          "B. 對所有合法輸入能正確求出 GCD：50 分",
          "C. 正確輸出：15 分",
          "D. 程式可編譯、邏輯清楚：10 分",
          "E. 演算法效率：10 分",
        ],
      },
    },
    code: `
#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    int ans = 1;
    int limit = (a < b ? a : b);
    for (int d = 1; d <= limit; ++d) {
        if (a % d == 0 && b % d == 0) ans = d;
    }
    cout << ans << '\n';
    return 0;
}
`,
  },
];

  tests.forEach(async (test, i, ar) => {
    if (i) return;
    // send Question
    const q_res = await fetch("/api/v1/questions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(test.question),
      credentials: "include",
    });
    const q_data = await q_res.json();
    if (!q_data.success) console.error(`Failed: No.${i + 1} tests`);

    // send Submission (API uses external question_uuid now)
    const s_res = await fetch("/api/v1/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question_uuid: q_data.uuid,
        language: "c/c++",
        code: test.code,
      }),
      credentials: "include",
    });
    const s_data = await s_res.json();
    if (!s_data.success) console.error(`Failed: No.${i + 1} tests`);
    const res = await fetch("/api/v1/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "GRADE_CODES",
          question_uuid: q_data.uuid,
        }),
        credentials: "include",
      });
      const data = await res.json();
      console.log(JSON.stringify(data));
      // alert(JSON.stringify(data, null, 2));
      console.log(data);
  });
})();
