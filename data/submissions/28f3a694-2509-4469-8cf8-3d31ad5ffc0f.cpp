#include <iostream>
#define PI 3.14

using namespace std;

int main() {
    double r;
    while (cin >> r) {
        cout << r * r * PI * 4 << " " << r * r * r * PI * 4 / 3 << endl;
    }
    return 0;
}