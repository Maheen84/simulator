namespace QueueSim;

// Times are in minutes. Mean and Sd describe one time (gap between arrivals, or service).
public record Dist(string Type, double Mean, double Sd)
{
    // Squared coefficient of variation = variance / mean^2
    public double Scv => Type switch { "exponential" => 1.0, "constant" => 0.0, _ => Math.Pow(Sd / Mean, 2) };
    public string Kendall => Type switch { "exponential" => "M", "constant" => "D", _ => "G" };

    public void Check()
    {
        if (Type is not ("exponential" or "uniform" or "normal" or "gamma" or "constant"))
            throw new ArgumentException("Unknown distribution.");
        if (!(Mean > 0) || !double.IsFinite(Mean)) throw new ArgumentException("Mean must be positive.");
        if (Type is not ("exponential" or "constant") && !(Sd > 0 && double.IsFinite(Sd)))
            throw new ArgumentException("Standard deviation must be positive.");
        if (Type == "uniform" && Sd * Math.Sqrt(3) > Mean)
            throw new ArgumentException("Uniform: SD is too large (it would give negative times).");
    }
}

public record ModelInput(Dist Arrival, Dist Service, int Servers, double[] Shares, int Capacity = 0);
public record ClassResult(int Priority, double Lq, double Wq, double W, double L);
public record ModelResult(string Model, bool Exact, double Lambda, double Mu, double Rho,
    double? P0, double PWait, double Lq, double Wq, double W, double L, List<ClassResult> Classes,
    List<string> Steps, double Blocked = 0, double[] Probabilities = null);

public static class QueueModels
{
    // M/M/c : returns P0 (empty system) and Erlang C (probability of waiting)
    public static (double p0, double pWait) ErlangC(double lambda, double mu, int c)
    {
        double a = lambda / mu, rho = a / c, term = 1, sum = 0;
        for (int n = 0; n < c; n++)
        {
            sum += term;                 // a^n / n!
            term *= a / (n + 1);
        }
        double last = term / (1 - rho);  // a^c / (c! (1 - rho))
        double p0 = 1 / (sum + last);
        return (p0, last * p0);
    }

    public static ModelResult Solve(ModelInput x)
    {
        x.Arrival.Check();
        x.Service.Check();
        if (x.Servers < 1 || x.Servers > 50) throw new ArgumentException("Servers must be 1 to 50.");

        double lambda = 1 / x.Arrival.Mean, mu = 1 / x.Service.Mean;
        int c = x.Servers;
        double rho = lambda / (c * mu);
        if (x.Capacity > 0) return SolveLimited(x, lambda, mu);
        if (rho >= 1)
            throw new ArgumentException($"Unstable system: utilisation = {rho:F2}. It must be below 1.");

        var (p0, pWait) = ErlangC(lambda, mu, c);
        double wqMMc = pWait / (c * mu - lambda);

        // Allen-Cunneen formula. It is exact for M/M/c and M/G/1 (Pollaczek-Khinchine).
        double wq = wqMMc * (x.Arrival.Scv + x.Service.Scv) / 2;

        string a = x.Arrival.Kendall, s = x.Service.Kendall;
        bool exact = a == "M" && (s == "M" || c == 1);
        string model = $"{a}/{s}/{c}";

        var classes = new List<ClassResult>();
        if (x.Shares is { Length: > 1 })
        {
            if (x.Shares.Any(p => !(p > 0))) throw new ArgumentException("Priority shares must be positive.");
            double total = x.Shares.Sum(), before = 0;
            for (int k = 0; k < x.Shares.Length; k++)
            {
                double share = x.Shares[k] / total;
                double after = before + share * rho;
                // Non-preemptive priority (Cobham formula)
                double wqk = wq * (1 - rho) / ((1 - before) * (1 - after));
                double lk = share * lambda;
                classes.Add(new ClassResult(k + 1, lk * wqk, wqk, wqk + 1 / mu, lk * (wqk + 1 / mu)));
                before = after;
            }
        }

        double W = wq + 1 / mu;
        var steps = new List<string>
        {
            $"Arrival rate λ = 1 / {x.Arrival.Mean:0.###} = {lambda:0.####} per minute",
            $"Service rate µ = 1 / {x.Service.Mean:0.###} = {mu:0.####} per minute",
            $"Utilisation ρ = λ / (c × µ) = {lambda:0.####} / ({c} × {mu:0.####}) = {rho:0.####}",
            $"Chance of waiting in M/M/{c} (Erlang C) = {pWait:0.####}",
            $"Wq for M/M/{c} = C / (c×µ − λ) = {wqMMc:0.####} min"
        };
        if (!(a == "M" && s == "M"))
            steps.Add($"Wq = {wqMMc:0.####} × (Ca² + Cs²) / 2 = {wqMMc:0.####} × ({x.Arrival.Scv:0.###} + {x.Service.Scv:0.###}) / 2 = {wq:0.####} min");
        steps.Add($"Lq = λ × Wq = {lambda * wq:0.####}");
        steps.Add($"W = Wq + 1/µ = {W:0.####} min,  L = λ × W = {lambda * W:0.####}");
        return new ModelResult(model, exact, lambda, mu, rho,
            model.StartsWith("M/M") ? p0 : null, pWait, lambda * wq, wq, W, lambda * W, classes, steps);
    }

    // M/M/c/K : at most K patients in the clinic; others are turned away
    private static ModelResult SolveLimited(ModelInput x, double lambda, double mu)
    {
        int c = x.Servers, K = x.Capacity;
        if (x.Arrival.Type != "exponential" || x.Service.Type != "exponential")
            throw new ArgumentException("Limited capacity formulas need exponential arrival and service.");
        if (K < c || K > 1000) throw new ArgumentException("Capacity K must be from the number of servers to 1000.");
        if (x.Shares is { Length: > 1 })
            throw new ArgumentException("For limited capacity with priority, please use the Simulator.");

        var p = new double[K + 1];
        p[0] = 1;
        for (int n = 1; n <= K; n++) p[n] = p[n - 1] * lambda / (Math.Min(n, c) * mu);
        double total = p.Sum();
        for (int n = 0; n <= K; n++) p[n] /= total;

        double lq = 0, wait = 0;
        for (int n = c; n <= K; n++) lq += (n - c) * p[n];
        for (int n = c; n < K; n++) wait += p[n];
        double effective = lambda * (1 - p[K]), wq = lq / effective;
        double pWait = wait / (1 - p[K]), L = lq + effective / mu;
        var steps = new List<string>
        {
            $"λ = {lambda:0.####}, µ = {mu:0.####}, c = {c}, K = {K}",
            $"Probability of an empty clinic P0 = {p[0]:0.####}",
            $"Probability the clinic is full PK = {p[K]:0.####}",
            $"Accepted arrival rate λe = λ × (1 − PK) = {effective:0.####}",
            $"Lq = sum of (n − c) × Pn = {lq:0.####}",
            $"Wq = Lq / λe = {wq:0.####} min"
        };
        return new ModelResult($"M/M/{c}/{K}", true, lambda, mu, effective / (c * mu), p[0], pWait, lq, wq,
            wq + 1 / mu, L, new(), steps, p[K], p.Take(31).ToArray());
    }
}
