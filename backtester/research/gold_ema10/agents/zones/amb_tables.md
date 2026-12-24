## A. amb_fill share, IS, fills 06:00-10:00

| segment | n (fixed) | amb candle_b10 fixed % | amb candle_b10 trail % | amb pivot fixed % | amb zone stop fixed % |
|---|---|---|---|---|---|
| baseline | 3910 | 3.12 | 4.99 | 0.05 |  |
| no zone touched | 828 | 3.38 | 4.91 | 0.12 |  |
| zone_any | 3082 | 3.05 | 5.01 | 0.03 |  |
| base 15m | 343 | 2.62 | 3.65 | 0.00 | 0.00 |
| base 30m | 202 | 1.98 | 2.62 | 0.00 | 0.00 |
| ob 15m | 1377 | 3.20 | 4.97 | 0.00 | 0.00 |
| ob 30m | 946 | 3.28 | 4.44 | 0.11 | 0.00 |
| pivot 15m | 2604 | 2.96 | 5.04 | 0.04 | 0.00 |
| pivot 30m | 2104 | 3.14 | 4.97 | 0.05 | 0.00 |
| pivot 30m fresh | 764 | 2.88 | 4.83 | 0.00 |  |
| open air (ob 30m room >= 10R) | 795 | 4.03 | 6.18 | 0.00 |  |

## B. candle_b10 fixed under the three ambiguous-fill treatments, IS, 06:00-10:00

| segment | E[TP1] pess / mid / opt | E[TP2] pess / mid / opt | seg − rest at TP1: pess / mid / opt [95% CI of mid] | seg − rest at TP2: pess / mid / opt [95% CI of mid] |
|---|---|---|---|---|
| baseline | +0.004 / +0.025 / +0.037 | +0.007 / +0.026 / +0.040 |  |  |
| no zone touched | +0.051 / +0.076 / +0.087 | +0.068 / +0.089 / +0.106 | +0.058 / +0.065 / +0.064 [-0.02, +0.14] | +0.078 / +0.080 / +0.084 [-0.03, +0.19] |
| zone_any | -0.008 / +0.011 / +0.023 | -0.009 / +0.009 / +0.022 | -0.058 / -0.065 / -0.064 [-0.14, +0.02] | -0.078 / -0.080 / -0.084 [-0.19, +0.03] |
| base 15m | -0.038 / -0.029 / -0.012 | -0.135 / -0.127 / -0.111 | -0.046 / -0.060 / -0.054 [-0.18, +0.06] | -0.155 / -0.168 / -0.165 [-0.32, -0.01] |
| base 30m | -0.059 / -0.045 / -0.040 | -0.021 / -0.006 / -0.001 | -0.067 / -0.074 / -0.081 [-0.21, +0.07] | -0.029 / -0.033 / -0.042 [-0.23, +0.18] |
| ob 15m | -0.015 / +0.003 / +0.017 | -0.044 / -0.026 / -0.012 | -0.030 / -0.034 / -0.030 [-0.10, +0.03] | -0.078 / -0.080 / -0.080 [-0.18, +0.01] |
| ob 30m | -0.030 / -0.011 / +0.003 | -0.084 / -0.068 / -0.053 | -0.045 / -0.047 / -0.044 [-0.13, +0.03] | -0.120 / -0.124 / -0.122 [-0.23, -0.03] |
| pivot 15m | +0.006 / +0.025 / +0.037 | +0.005 / +0.024 / +0.036 | +0.005 / -0.000 / -0.001 [-0.07, +0.07] | -0.005 / -0.007 / -0.010 [-0.10, +0.08] |
| pivot 30m | +0.028 / +0.051 / +0.062 | +0.008 / +0.029 / +0.040 | +0.052 / +0.056 / +0.054 [-0.01, +0.12] | +0.002 / +0.006 / +0.002 [-0.08, +0.10] |
| pivot 30m fresh | +0.115 / +0.139 / +0.148 | +0.119 / +0.143 / +0.152 | +0.137 / +0.142 / +0.138 [+0.07, +0.22] | +0.139 / +0.145 / +0.140 [+0.03, +0.26] |
| open air (ob 30m room >= 10R) | +0.129 / +0.165 / +0.177 | +0.113 / +0.147 / +0.159 | +0.157 / +0.175 / +0.175 [+0.10, +0.26] | +0.133 / +0.152 / +0.150 [+0.03, +0.28] |

## C. recommended segments: pivot stop and candle_b10 treatments, IS and OOS, 06:00-10:00

| segment | sample | stop / treatment | mode | n | amb % | E[TP1] | E[TP2] | seg − rest TP1 [95% CI] | seg − rest TP2 [95% CI] |
|---|---|---|---|---|---|---|---|---|---|
| fresh pivot_30 (first touch of a 30m swing candle) | IS | candle_b10 pess | fixed | 764 | 2.88 | +0.115 | +0.119 | +0.137 [+0.06, +0.21] | +0.139 [+0.02, +0.25] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | candle_b10 mid | fixed | 748 | 0.80 | +0.139 | +0.143 | +0.142 [+0.07, +0.22] | +0.145 [+0.03, +0.26] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | candle_b10 opt | fixed | 742 | 0.00 | +0.148 | +0.152 | +0.138 [+0.06, +0.22] | +0.140 [+0.02, +0.26] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | candle_b10 pess | trail | 1386 | 4.83 | +0.102 | +0.097 | +0.114 [+0.06, +0.17] | +0.087 [-0.00, +0.17] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | candle_b10 mid | trail | 1337 | 1.35 | +0.142 | +0.137 | +0.117 [+0.06, +0.18] | +0.090 [-0.00, +0.18] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | candle_b10 opt | trail | 1319 | 0.00 | +0.158 | +0.152 | +0.118 [+0.06, +0.18] | +0.089 [-0.00, +0.18] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | pivot | fixed | 764 | 0.00 | +0.082 | +0.101 | +0.081 [-0.00, +0.17] | +0.087 [-0.03, +0.20] |
| fresh pivot_30 (first touch of a 30m swing candle) | IS | pivot | trail | 1386 | 0.14 | +0.083 | +0.073 | +0.070 [+0.01, +0.14] | +0.045 [-0.04, +0.13] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | candle_b10 pess | fixed | 270 | 0.74 | -0.007 | +0.122 | +0.001 [-0.14, +0.14] | +0.093 [-0.10, +0.28] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | candle_b10 mid | fixed | 269 | 0.37 | -0.004 | +0.126 | -0.008 [-0.15, +0.13] | +0.083 [-0.11, +0.28] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | candle_b10 opt | fixed | 268 | 0.00 | +0.000 | +0.131 | -0.025 [-0.16, +0.11] | +0.067 [-0.13, +0.26] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | candle_b10 pess | trail | 482 | 2.90 | -0.000 | +0.064 | +0.013 [-0.09, +0.11] | +0.025 [-0.12, +0.17] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | candle_b10 mid | trail | 472 | 0.85 | +0.021 | +0.087 | -0.004 [-0.11, +0.10] | +0.009 [-0.14, +0.15] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | candle_b10 opt | trail | 468 | 0.00 | +0.030 | +0.096 | -0.015 [-0.12, +0.09] | -0.004 [-0.15, +0.14] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | pivot | fixed | 270 | 0.00 | -0.015 | -0.007 | -0.020 [-0.15, +0.11] | +0.011 [-0.18, +0.20] |
| fresh pivot_30 (first touch of a 30m swing candle) | OOS | pivot | trail | 482 | 0.21 | +0.021 | -0.003 | +0.000 [-0.11, +0.10] | -0.011 [-0.16, +0.14] |
| open air (no opposing ob_30 zone within 10R) | IS | candle_b10 pess | fixed | 795 | 4.03 | +0.129 | +0.113 | +0.157 [+0.08, +0.24] | +0.133 [+0.02, +0.25] |
| open air (no opposing ob_30 zone within 10R) | IS | candle_b10 mid | fixed | 771 | 1.04 | +0.165 | +0.147 | +0.175 [+0.10, +0.26] | +0.152 [+0.03, +0.28] |
| open air (no opposing ob_30 zone within 10R) | IS | candle_b10 opt | fixed | 763 | 0.00 | +0.177 | +0.159 | +0.175 [+0.10, +0.26] | +0.150 [+0.03, +0.28] |
| open air (no opposing ob_30 zone within 10R) | IS | candle_b10 pess | trail | 1506 | 6.18 | +0.110 | +0.129 | +0.127 [+0.07, +0.18] | +0.130 [+0.04, +0.21] |
| open air (no opposing ob_30 zone within 10R) | IS | candle_b10 mid | trail | 1431 | 1.26 | +0.168 | +0.188 | +0.152 [+0.09, +0.21] | +0.156 [+0.07, +0.24] |
| open air (no opposing ob_30 zone within 10R) | IS | candle_b10 opt | trail | 1413 | 0.00 | +0.183 | +0.203 | +0.152 [+0.09, +0.21] | +0.156 [+0.07, +0.24] |
| open air (no opposing ob_30 zone within 10R) | IS | pivot | fixed | 795 | 0.00 | +0.068 | +0.073 | +0.064 [-0.02, +0.14] | +0.053 [-0.06, +0.18] |
| open air (no opposing ob_30 zone within 10R) | IS | pivot | trail | 1506 | 0.20 | +0.049 | +0.042 | +0.028 [-0.04, +0.09] | +0.006 [-0.09, +0.10] |
| open air (no opposing ob_30 zone within 10R) | OOS | candle_b10 pess | fixed | 321 | 2.49 | +0.047 | +0.159 | +0.073 [-0.05, +0.21] | +0.146 [-0.04, +0.34] |
| open air (no opposing ob_30 zone within 10R) | OOS | candle_b10 mid | fixed | 318 | 1.57 | +0.057 | +0.170 | +0.071 [-0.06, +0.20] | +0.145 [-0.04, +0.34] |
| open air (no opposing ob_30 zone within 10R) | OOS | candle_b10 opt | fixed | 313 | 0.00 | +0.073 | +0.188 | +0.071 [-0.06, +0.20] | +0.146 [-0.04, +0.35] |
| open air (no opposing ob_30 zone within 10R) | OOS | candle_b10 pess | trail | 635 | 5.04 | +0.011 | +0.101 | +0.029 [-0.07, +0.12] | +0.077 [-0.07, +0.21] |
| open air (no opposing ob_30 zone within 10R) | OOS | candle_b10 mid | trail | 614 | 1.79 | +0.049 | +0.138 | +0.033 [-0.06, +0.12] | +0.080 [-0.07, +0.22] |
| open air (no opposing ob_30 zone within 10R) | OOS | candle_b10 opt | trail | 603 | 0.00 | +0.065 | +0.159 | +0.031 [-0.06, +0.12] | +0.081 [-0.07, +0.22] |
| open air (no opposing ob_30 zone within 10R) | OOS | pivot | fixed | 321 | 0.00 | +0.125 | +0.091 | +0.163 [+0.03, +0.29] | +0.141 [-0.04, +0.33] |
| open air (no opposing ob_30 zone within 10R) | OOS | pivot | trail | 635 | 0.16 | +0.090 | -0.003 | +0.095 [-0.01, +0.19] | -0.011 [-0.16, +0.14] |