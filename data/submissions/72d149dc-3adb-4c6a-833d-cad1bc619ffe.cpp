
#include <iostream>
#include <vector>
using namespace std;
int main() {
    int n;
    cin >> n;
    vector<int> nums(n);
    for (int i = 0; i < n; ++i) cin >> nums[i];
    int mx = nums[0];
    for (int i = 1; i < n; ++i) {
        if (nums[i] > mx) mx = nums[i];
    }
    cout << mx << '
';
    return 0;
}
