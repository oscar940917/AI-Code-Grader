#include <iostream>

using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    char ch;
    long long count = 0;
    long long sum = 0;

    while (cin.get(ch) && ch != '@') {
        if (ch >= '0' && ch <= '9') {
            count++;
            sum += ch - '0';
        }
    }

    cout << count << " 個阿拉伯數字,和為 " << sum << '\n';
    return 0;
}