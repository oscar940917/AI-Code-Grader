#include <algorithm>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>

using namespace std;

int coinChange(const vector<int>& coins, int amount) {
    if (amount == 0) {
        return 0;
    }

    const int INF = amount + 1;
    vector<int> dp(amount + 1, INF);
    dp[0] = 0;

    for (int i = 1; i <= amount; ++i) {
        for (int coin : coins) {
            if (coin > 0 && coin <= i && dp[i - coin] != INF) {
                dp[i] = min(dp[i], dp[i - coin] + 1);
            }
        }
    }

    return dp[amount] == INF ? -1 : dp[amount];
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    string line1, line2;
    if (!getline(cin, line1) || !getline(cin, line2)) {
        return 0;
    }

    for (char& ch : line1) {
        if (ch == ',') {
            ch = ' ';
        }
    }

    vector<int> coins;
    stringstream ss(line1);
    int coin = 0;
    while (ss >> coin) {
        coins.push_back(coin);
    }

    int amount = stoi(line2);
    cout << coinChange(coins, amount) << '\n';

    return 0;
}