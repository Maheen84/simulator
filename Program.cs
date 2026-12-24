// Hospital Queue System - starting point of the program.
// Group B, BSCS Evening Sem 6 Section A - Modelling and Simulation (CS-577)
using QueueSim;

var app = WebApplication.CreateBuilder(args).Build();
app.UseDefaultFiles();
app.UseStaticFiles();

IResult Safe(Func<IResult> work)
{
    try { return work(); }
    catch (ArgumentException e) { return Results.BadRequest(e.Message); }
    catch (Exception) { return Results.BadRequest("Could not process. Check your input or Excel file."); }
}

app.MapPost("/api/model", (ModelInput x) => Safe(() => Results.Ok(QueueModels.Solve(x))));
app.MapPost("/api/simulate", (SimInput x) => Safe(() => Results.Ok(Simulator.Run(x))));
app.MapPost("/api/export", (SimInput x) => Safe(() => Results.File(ExcelService.Export(Simulator.Run(x)),
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "simulation.xlsx")));
app.MapPost("/api/excel", async (HttpRequest request) =>
{
    var form = await request.ReadFormAsync();
    var file = form.Files.FirstOrDefault();
    int.TryParse(form["servers"], out int servers);
    var copy = new MemoryStream();
    if (file != null) await file.CopyToAsync(copy);
    copy.Position = 0;
    return Safe(() => Results.Ok(ExcelService.Read(copy, Math.Max(1, servers))));
});

// Loads the sample file in the SampleData folder (one click in the Data screen)
app.MapGet("/api/sample", (int? servers) => Safe(() =>
{
    using var file = File.OpenRead(Path.Combine(app.Environment.ContentRootPath, "SampleData", "clinic_sample_data_300.xlsx"));
    var copy = new MemoryStream();
    file.CopyTo(copy);
    copy.Position = 0;
    return Results.Ok(ExcelService.Read(copy, Math.Max(1, servers ?? 4)));
}));

app.Run();
