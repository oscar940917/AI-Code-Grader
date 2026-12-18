#include <iostream>
using namespace std;

int main() {
    int data[26] = {0};
    char c;
    while (cin >> c) {
        if ('a' <= c && c <= 'z') {
            //
            data[c - 'a'] += 1;
        } else {
            //
            for (int i = 0; i < 26; ++i) {
                while (data[i]) {
                    cout << (char)('A' + i);
                    --(data[i]);
                }
            }
            cout << '\n';
        }
    }
    for (int i = 0; i < 26; ++i) {
        while (data[i]) {
            cout << (char)('A' + i);
            --(data[i]);
        }
    }
    cout << '\n';
    return 0;
}