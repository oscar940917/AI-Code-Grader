#include <stdio.h>

int main(void) {
    int a, b;
    char op;

    while (scanf("%d %c %d", &a, &op, &b) == 3) {
        if (op == '+') {
            printf("%d%c%d=%d\n", a, op, b, a + b);
        } else if (op == '-') {
            printf("%d%c%d=%d\n", a, op, b, a - b);
        } else if (op == '*') {
            printf("%d%c%d=%d\n", a, op, b, a * b);
        } else if (op == '/') {
            if (b == 0) {
                printf("Error\n");
            } else {
                printf("%d%c%d=%.2f\n", a, op, b, (double)a / b);
            }
        } else if (op == '%') {
            if (b == 0) {
                printf("Error\n");
            } else {
                printf("%d%c%d=%d\n", a, op, b, a % b);
            }
        } else if (op == '^') {
            long long result = 1;
            for (int i = 0; i < b; i++) {
                result *= a;
            }
            printf("%d%c%d=%lld\n", a, op, b, result);
        } else {
            printf("Invalid operator\n");
        }
    }

    return 0;
}