
#include <iostream>
using namespace std;
int main() {
    int a, b;
    cin >> a >> b;
    int ans = 1;
    int limit = (a < b ? a : b);
    for (int d = 1; d <= limit; ++d) {
        if (a % d == 0 && b % d == 0) ans = d;
    }
    cout << ans << '
';
    return 0;
}
