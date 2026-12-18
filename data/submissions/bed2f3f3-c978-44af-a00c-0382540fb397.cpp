#include <stdio.h>

int GCD(int a, int b), LCM(int a, int b);

int main() {
    int T;
    int p, q;
    if (scanf("%d", &T) != 1) {
        return 0;
    }

    for (int i = 0; i < T; i++) {
        if (scanf("%d %d", &p, &q) == 2) {
            printf("%d %d\n", GCD(p, q), LCM(p, q));
        }
    }

    return 0;
}

int GCD(int a, int b) {
    while (b != 0) {
        int temp = a % b;
        a = b;
        b = temp;
    }
    return a;
}

int LCM(int a, int b) {
    if (a == 0 || b == 0) {
        return 0;
    }
    return a / (GCD(a, b)) * b;
}