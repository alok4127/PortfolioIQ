package io.portfolioiq.analytics;

import java.util.*;

public final class Statistics {
  private Statistics() {}

  public record Point(
      String day, double portfolio, double benchmark, double drawdown, double daily) {}

  public record Summary(
      Double periodReturn,
      Double benchmarkReturn,
      Double excess,
      Double volatility,
      Double drawdown,
      Double beta,
      Double correlation,
      int observations) {}

  public static Summary summarize(List<Point> points) {
    int n = points.size() - 1;
    if (n < 1) return new Summary(null, null, null, null, null, null, null, 0);
    double p = points.getLast().portfolio() / points.getFirst().portfolio() - 1;
    double b = points.getLast().benchmark() / points.getFirst().benchmark() - 1;
    double sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, dd = 0, peak = points.getFirst().portfolio();
    for (int i = 1; i <= n; i++) {
      var cur = points.get(i);
      var prev = points.get(i - 1);
      double x = cur.portfolio() / prev.portfolio() - 1, y = cur.benchmark() / prev.benchmark() - 1;
      sx += x;
      sy += y;
      sxx += x * x;
      syy += y * y;
      sxy += x * y;
      peak = Math.max(peak, cur.portfolio());
      dd = Math.min(dd, cur.portfolio() / peak - 1);
    }
    double vx = Math.max(0, sxx - sx * sx / n),
        vy = Math.max(0, syy - sy * sy / n),
        cov = sxy - sx * sy / n;
    return new Summary(
        p,
        b,
        p - b,
        n >= 2 ? Math.sqrt(vx / (n - 1) * 252) : null,
        dd,
        n >= 20 && vy > 1e-14 ? cov / vy : null,
        n >= 20 && vx > 1e-14 && vy > 1e-14 ? cov / Math.sqrt(vx * vy) : null,
        n);
  }
}
