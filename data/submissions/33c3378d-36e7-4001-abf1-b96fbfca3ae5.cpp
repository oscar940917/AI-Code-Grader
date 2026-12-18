#include <stdio.h>

void func(const int arr[], int i, int *oddCount, int *evenCount);

int main() {
    int nums[20];
    int i = 0;
    int even = 0, odd = 0;

    while (i < 20 && scanf("%d", &nums[i]) == 1) {
        i++;
    }

    func(nums, i, &odd, &even);

    printf("%d個奇數,%d個偶數\n", odd, even);

    return 0;
}
void func(const int arr[], int size, int *oddCount, int *evenCount) {
    *oddCount = 0;
    *evenCount = 0;

    for (int i = 0; i < size; i++) {
        if (arr[i] % 2 == 0) {
            (*evenCount)++;
        } else {
            (*oddCount)++;
        }
    }
}