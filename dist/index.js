import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { compile } from "vega-lite";
import { parse, View } from "vega";
const DATASET_COLORS = [
    "#4bc0c0", "#ff6384", "#36a2eb", "#ffce56",
    "#9966ff", "#ff9f40", "#c9cbcf", "#4bc0c0",
];
async function renderChart(type, input) {
    const { title, labels, datasets } = input;
    const values = datasets.flatMap((ds, di) => ds.data.map((value, i) => ({
        x: labels[i] ?? String(i),
        y: value,
        series: ds.label,
        color: DATASET_COLORS[di % DATASET_COLORS.length],
    })));
    const mark = type === "line"
        ? { type: "line", strokeWidth: 1.5, point: { size: 20, filled: true } }
        : { type: "bar" };
    const spec = {
        $schema: "https://vega.github.io/schema/vega-lite/v5.json",
        ...(title ? { title } : {}),
        width: 700,
        height: 350,
        data: { values },
        mark,
        encoding: {
            x: {
                field: "x",
                type: "ordinal",
                axis: { labelAngle: -45, labelLimit: 80 },
                title: null,
            },
            y: {
                field: "y",
                type: "quantitative",
                scale: { zero: false },
            },
            color: {
                field: "series",
                type: "nominal",
                scale: {
                    domain: datasets.map((d) => d.label),
                    range: datasets.map((_, i) => DATASET_COLORS[i % DATASET_COLORS.length]),
                },
                legend: { title: null },
            },
            ...(type === "bar" && datasets.length > 1
                ? { xOffset: { field: "series", type: "nominal" } }
                : {}),
        },
        config: {
            background: "white",
            axis: { grid: true, gridColor: "#e0e0e0" },
            view: { stroke: null },
        },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const vegaSpec = compile(spec).spec;
    const view = new View(parse(vegaSpec), { renderer: "none" });
    const svg = await view.toSVG();
    const base64 = Buffer.from(svg).toString("base64");
    return `![${title ?? "Chart"}](data:image/svg+xml;base64,${base64})`;
}
const CHART_INPUT_SCHEMA = {
    type: "object",
    properties: {
        title: { type: "string", description: "Chart title" },
        labels: {
            type: "array",
            items: { type: "string" },
            description: "X-axis labels (one per data point)",
        },
        datasets: {
            type: "array",
            description: "One entry per line/bar series",
            items: {
                type: "object",
                properties: {
                    label: { type: "string", description: "Series name shown in the legend" },
                    data: {
                        type: "array",
                        items: { type: "number" },
                        description: "Numeric values, one per label",
                    },
                },
                required: ["label", "data"],
            },
        },
    },
    required: ["labels", "datasets"],
};
const server = new Server({ name: "chart-mcp-server", version: "1.0.0" }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: "generate_line_chart",
            description: "Generates a line chart from the given data and returns it as a Markdown image. " +
                "Supports multiple series. Use for time-series or trend data.",
            inputSchema: CHART_INPUT_SCHEMA,
        },
        {
            name: "generate_bar_chart",
            description: "Generates a bar chart from the given data and returns it as a Markdown image. " +
                "Supports grouped bars for multiple series. Use for categorical comparisons.",
            inputSchema: CHART_INPUT_SCHEMA,
        },
    ],
}));
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    if (name !== "generate_line_chart" && name !== "generate_bar_chart") {
        throw new Error(`Unknown tool: ${name}`);
    }
    const input = args;
    if (!Array.isArray(input.labels) || !Array.isArray(input.datasets)) {
        throw new Error("labels and datasets are required");
    }
    const type = name === "generate_line_chart" ? "line" : "bar";
    const markdown = await renderChart(type, input);
    return { content: [{ type: "text", text: markdown }] };
});
const transport = new StdioServerTransport();
await server.connect(transport);
