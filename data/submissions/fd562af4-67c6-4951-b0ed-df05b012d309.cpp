#include <iostream>
#include <iomanip>
#define PI 3.14

using namespace std;

int main() {
    double r;
    while(cin >> r) {
        cout
            << fixed << setprecision(2)
            << 4 * r * r * PI << " "
            << (double)4 / 3 * PI * r * r * r
            << endl;
    }
    return 0;
}
