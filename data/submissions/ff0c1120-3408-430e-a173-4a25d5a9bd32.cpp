#include <iostream>

int main() {
    char ch;
    long long count = 0;
    long long sum = 0;

    while (std::cin.get(ch)) {
        if (ch == '@') {
            break;
        }
        if (ch >= '0' && ch <= '9') {
            count++;
            sum += ch - '0';
        }
    }

    std::cout << count << " 個阿拉伯數字,和為 " << sum << '\n';
    return 0;
}