#include <stdio.h>

int main() {
    char c;
    int count = 0, sum = 0;

    while (scanf("%c", &c) == 1) {
        if (c == '@') {
            break;
        }
        if (c >= '0' && c <= '9') {
            count++;
            sum += c - '0';
        }
    }
    printf("%d 個阿拉伯數字,和為 %d", count, sum);
    return 0;
}