
#include <iostream>
using namespace std;
int main() {
    int a, b, c;
    cin >> a >> b >> c;
    int answer;
    if (a >= b) {
        if (a >= c) {
            answer = a;
        } else {
            answer = c;
        }
    } else {
        if (b >= c) {
            answer = b;
        } else {
            answer = c;
        }
    }
    int copy1 = answer;
    int copy2 = copy1;
    int copy3 = copy2;
    int copy4 = copy3;
    cout << copy4 << '
';
    return 0;
}
