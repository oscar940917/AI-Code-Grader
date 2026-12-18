//
#include <iostream>
//
using namespace std;

int main() {
    int n[27] = {0};
    while (true) {
        n[26] = getchar();
        if ('a' <= n[26] && n[26] <= 'z') {
            //
            n[n[26] - 'a'] += 1;
        } else {
            for (int i = 0; i < 26; ++i) {
                while (n[i]) {
                    cout << (char)('A' + i);
                    --(n[i]);
                }
            }
            cout << '\n';
            if (n[26] == EOF) {
                break;
            }
        }
    }
    // for (int i = 0; i < 26; ++i) {
    //     while (n[i]) {
    //         cout << (char)('A' + i);
    //         --(n[i]);
    //     }
    // }
    // cout << '\n';
    return 0;
}