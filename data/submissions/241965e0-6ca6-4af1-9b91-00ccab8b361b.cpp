#include <stdio.h>
#include <string.h>

int main() {
    char line[256];
    long long num1, num2;
    char op;

    // 逐行讀取直到檔案結尾 (EOF)
    while (fgets(line, sizeof(line), stdin) != NULL) {
        // 忽略純空行
        if (line[0] == '\n' || line[0] == '\r') continue;

        // 解析格式：若開頭無法讀出 "數字 符號 數字" (例如 (-2)^3)
        if (sscanf(line, " %lld %c %lld", &num1, &op, &num2) != 3) {
            printf("Invalid operator\n");
            continue;
        }

        if (op == '+') {
            printf("%lld+%lld=%lld\n", num1, num2, num1 + num2);
        } else if (op == '-') {
            printf("%lld-%lld=%lld\n", num1, num2, num1 - num2);
        } else if (op == '*') {
            printf("%lld*%lld=%lld\n", num1, num2, num1 * num2);
        } else if (op == '/') {
            if (num2 == 0) {
                printf("Error\n");
            } else {
                printf("%lld/%lld=%.2f\n", num1, num2, (double)num1 / num2);
            }
        } else if (op == '%') {
            if (num2 == 0) {
                printf("Error\n");
            } else {
                printf("%lld%%%lld=%lld\n", num1, num2, num1 % num2);
            }
        } else if (op == '^') {
            long long result = 1;
            for (long long i = 0; i < num2; i++) {
                result *= num1;
            }
            printf("%lld^%lld=%lld\n", num1, num2, result);
        } else {
            printf("Invalid operator\n");
        }
    }

    return 0;
}
