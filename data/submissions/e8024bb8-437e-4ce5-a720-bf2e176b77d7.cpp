#include <stdio.h>

#define MAX_SIZE 20

void print_min_max(const int arr[], int count) {
    int max_val = arr[0];
    int min_val = arr[0];

    for (int i = 1; i < count; i++) {
        if (arr[i] > max_val) {
            max_val = arr[i];
        }
        if (arr[i] < min_val) {
            min_val = arr[i];
        }
    }

    printf("最大值:%d,最小值:%d\n", max_val, min_val);
}

int main(void) {
    int arr[MAX_SIZE];
    int count = 0;
    int value;

    while (count < MAX_SIZE && scanf("%d", &value) == 1) {
        arr[count] = value;
        count++;
    }

    if (count > 0) {
        print_min_max(arr, count);
    }

    return 0;
}