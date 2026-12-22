# Contributing

Read OpenTelemetry project [contributing
guide](https://github.com/open-telemetry/community/blob/main/CONTRIBUTING.md)
for general information about the project.

* [Schema modeling rules](#schema-modeling-rules): Standardize solutions to common schema modeling problems for a more consistent user experience and less [bike shedding](https://en.wikipedia.org/wiki/Law_of_triviality).
* [Project tooling](#project-tooling): Project tooling used to improve consistency, reduce bugs, and improve the maintainer experience.
* [Pull request](#pull-requests): Guidelines for submitting pull requests.

## Schema modeling rules

The following rules are enforced when modeling the configuration schema.

These rules must be enforced when making changes to the schema; however, changes to the rules are permitted. In other words, the [versioning policy guarantees](VERSIONING.md#guarantees-and-allowed-changes) do not apply to the rules: so long as the versioning policy is not violated for existing properties, the modeling rules guiding new properties may change.

### Which JSON schema version?

The schema is modeled using JSON schema [draft 2020-12](https://json-schema.org/draft/2020-12).

This is reflected in top level schema documents by setting `"$schema": "https://json-schema.org/draft/2020-12/schema"`.

### What you see is what you get

The schema semantics should follow a "what you see is what you get" (or WYSIWYG) philosophy. Another way to frame this is that implementations should minimize the amount of magic that occurs as a result of the absence of an optional property.

For example, in the following snippet `.meter_provider` is not set and the semantics indicate that a noop meter provider should be used, rather than some default meter provider definitions with a periodic metric reader and OTLP exporter. WYSIWYG: there is no `.meter_provider` and you get the closest equivalent to an empty / null / unset meter provider.

```yaml
resource:
tracer_provider: ...
# meter_provider: ...
logger_provider: ...
propagators: ...
```

It's not always possible to follow this philosophy. For example, when `.attribute_limits` is not set, the SDK defaults to using `.attribute_limits.attribute_count_limit: 128`, whereas a rigid interpretation of WYSIWYG would suggest the default should be no limit. In this case we have competing concerns: WYSIWYG is in tension with a safe default experience for users, and with the defaults as indicated in the specification.

If it seems difficult to define default semantics that satisfy WYSIWYG, consider making the property required, which prevents the need to define default semantics.

NOTE: Doing extra configuration work when properties are not explicitly configured is attractive because it reduces required configuration. However, it increases the cognitive load on users, who now have to reference potentially multiple external documents to understand what to expect in the absence of a property. WYSIWYG results in configuration files that are more verbose but are more self-documenting. A terse user experience can be achieved by leveraging a higher order templating tool like [helm](https://helm.sh/), where a simplified set of configuration parameters can be interpreted by a template engine to output the full configuration file. For example, the [OpenTelemetry Collector Helm Chart](https://github.com/open-telemetry/opentelemetry-helm-charts/tree/main/charts/opentelemetry-collector) accepts a number of presets like `.presets.hostMetrics.enabled: true`, which produce much more verbose collector configuration YAML.

### What properties are part of schema?

Only properties that are described in [opentelemetry-specification](https://github.com/open-telemetry/opentelemetry-specification) or [semantic-conventions](https://github.com/open-telemetry/semantic-conventions) are modeled in the schema. However, it's acceptable to allow additional properties specific to a particular language or implementation, which are not covered by the schema. Model these by setting `"additionalProperties": true` (see [JSON schema additionalProperties](https://json-schema.org/understanding-json-schema/reference/object#additionalproperties)). Types should set `"additionalProperties": false` by default unless requested by an OpenTelemetry component [maintainer](https://github.com/open-telemetry/community/blob/main/guides/contributor/membership.md#maintainer) to support additional options.

### Property naming

To remove redundant information from the configuration file, prefixes for data produced by each of the providers will be removed from configuration options. For example, under the `meter_provider` configuration, metric readers are identified by the word `readers` rather than by `metric_readers`. Similarly, the prefix `span_` will be dropped for `tracer_provider` configuration, and `logrecord` for `logger_provider`.

### Property name case

Properties defined in the schema should be lower [snake case](https://en.wikipedia.org/wiki/Snake_case).

### Enum value case

[enum](https://json-schema.org/understanding-json-schema/reference/enum) values should be lower [snake case](https://en.wikipedia.org/wiki/Snake_case).

### Property name and enum value character set

Property names and enum values must match `^[A-Za-z_][A-Za-z0-9_]*$`, with no exceptions. This facilitates usage as identifiers in generated code. The stability of a property or an enum value is [recorded in an annotation](https://github.com/open-telemetry/opentelemetry-configuration/blob/main/VERSIONING.md#experimental-features), never in its name, so a property keeps the same name when it stabilizes.

### Type name case

Type names (the top-level types defined under `$defs`, e.g. `BatchSpanProcessor`) should be [PascalCase](https://en.wikipedia.org/wiki/Camel_case): they must match `^[A-Z][A-Za-z0-9]*$`. This facilitates usage as identifiers in generated code. The stability of a type is [recorded in an annotation](https://github.com/open-telemetry/opentelemetry-configuration/blob/main/VERSIONING.md#experimental-features) as well.

### Stability

The stability of a node is metadata about that node, so it is recorded beside the node rather than inside its name:

* `stability: development` on a property or a type.
* `enumStability: {<enum value>: development}` on an enum type, which records the stability of one value of that enum.

Both are stripped from `opentelemetry_configuration.json` when the schema is compiled, and both are kept in `opentelemetry_configuration_development.json`, so that a reader of the development schema can still tell which parts are under development. `enumDescriptions` and `defaultBehavior` are stripped from both. Omitting the annotations means stable.

`make compile-schema` produces two schemas from this one source. `opentelemetry_configuration.json` holds nothing under development, except the deprecated `<name>/development` aliases listed in `scripts/util.js`. `opentelemetry_configuration_development.json` holds everything and keeps the annotations. A config file selects one with its `stability` property, and a file that omits it is read with the stable schema.

An [extension point](https://github.com/open-telemetry/opentelemetry-configuration/blob/main/VERSIONING.md#extension-points) accepts any property name so that an SDK plugin can be configured. The stable schema still rejects every component it knows to be under development, because `make compile-schema` emits a `propertyNames` constraint listing those names. Any other name is accepted, so a plugin the schema has never heard of is accepted there whatever its stability.

### Properties requiring pattern matching

When a property requires pattern matching, use wildcard `*` (match any number of any character, including none) and `?` (match any single character) instead of regex. Matching is case-sensitive. If a single property with wildcards is likely to be insufficient to model the configuration requirements, accept `included` and `excluded` properties, each with an array of strings with wildcard entries. The wildcard entries should be joined with a logical OR. If `included` is not specified and `excluded` is specified, assume that all entries are included. If neither `included` nor `excluded` is specified, the parent property's default behavior applies. Apply `excluded` after applying `included`. Examples:

* Given `excluded: ["a*"]`: Match all except values starting with `a`.
* Given `included: ["a*", "b*"]`, `excluded: ["ab*"]`: Match any value starting with `a` or `b`, excluding values starting with `ab`.
* Given `included: ["a", "b"]`, `excluded: ["a"]`: Match values equal to `b`.

### Data modeling and environment variable substitution

Properties should be modeled using the most appropriate data structures and types to represent the information. This may result in a schema that doesn't support env var substitution for the [standard env vars](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk-environment-variables.md) where a type mismatch occurs. For example, the `OTEL_RESOURCE_ATTRIBUTES` env var is modeled as a string, consisting of a comma separated list of key-value pairs, which is not the natural way to model a mapping of key-value pairs in JSON schema.

In instances where there is a type mismatch between the JSON schema and equivalent standard env var, an alternative version of the property may be provided to resolve the mismatch. For example, resource attributes are configured at `.resource.attributes`, but `.resource.attributes_list` is available with a format matching that of `OTEL_RESOURCE_ATTRIBUTES`. Alternative properties are reserved for cases where there is a demonstrated need for platforms to be able to participate in configuration and there is no reasonable alternative.

### Name-value pairs

When a type requires a configurable list of name-value pairs (i.e. resource attributes, HTTP headers), model using an array of objects, each with `name` and `value` properties. While an array of name-value objects is slightly more verbose than an object where each key-value is an entry, the latter is preferred because:

* Avoids user input as keys, which ensures conformity with the [snake_case properties](#property-name-case) rule.
* Allows both the names and the values to be targets for [env var substitution]. For example:

  ```yaml
   tracer_provider:
     processors:
       - batch:
           exporter:
             otlp:
               headers:
                - name: ${AUTHORIZATION_HEADER_NAME:-api-key}
                  value: ${AUTHORIZATION_HEADER_VALUE}
  ```

### Required and null properties

JSON schema has two related but subtly different concepts involved in indicating the requirement level of properties and values:

* [`type` of `null`](https://json-schema.org/understanding-json-schema/reference/null): When a property includes a type of `null` along with other allowed types (i.e. `"type": ["string", "null"]`), it indicates that even if the property key is present, the value may be omitted. This is useful in a variety of situations:
  * When modeling properties with primitive types that are candidates for [env var substitution][], since allowing `null` means that the configuration is valid even if the referenced env var is undefined.
  * When modeling objects that do not require any properties. In these cases, either no properties are required, or there are no properties and the presence of the property key expresses the desired state.
* [required](https://json-schema.org/understanding-json-schema/reference/object#required): When a property is `required`, the key must be included in the object or the configuration is invalid. Properties should be required when there is no well-known default semantic (i.e. it's not clear what the behavior is when the property is absent).

For example:

```yaml
tracer_provider:
  processors:
   - simple:
       exporter:
         console:
  limits:
    attribute_value_length_limit: ${OTEL_SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT}
```

* `tracer_provider` is not required. When omitted, a noop tracer provider is used.
* `tracer_provider`'s type is `object`. There's no sensible tracer provider which does not minimally set one entry in `processors`.
* `exporter` is required. A simple processor without an exporter is invalid.
* `exporter`'s type is `object`. Setting `exporter` to `null` or any non-object value is invalid.
* `console`'s type is `["object", "null"]`. The console exporter has no properties, and we should not force the user to set an empty object (i.e `console: {}`).
* `limits` is not required. When omitted, default span limits are used.
* `limits`'s type is `object`. If a user includes the `limits` property, they must set at least one property. Setting `limits` to `null` is invalid.
* `attributes_value_length_limit` is not required. If omitted, no attribute length limits are applied.
* `attributes_value_length_limit`'s type is `["integer", "null]`. If null (i.e. because the `OTEL_SPAN_ATTRIBUTE_VALUE_LENGTH_LIMIT` env var is unset), no attribute length limits are applied.

If a property is _not_ required, it must include [`defaultBehavior`](./CONTRIBUTING.md#json-schema-source-and-output) describing the semantics when it is omitted. To differentiate between present but `null` and absent, non-required properties may optionally include [`nullBehavior`](./CONTRIBUTING.md#json-schema-source-and-output) describing the semantics when it is `null`.

If a property is required and nullable, it must include [`nullBehavior`](./CONTRIBUTING.md#json-schema-source-and-output) describing the semantics when it is `null`.

### Polymorphic types

JSON schema's [schema composition](https://json-schema.org/understanding-json-schema/reference/combining) keywords (`allOf`, `anyOf`, `oneOf`) offer a tempting mechanism for object-oriented style inheritance and polymorphic patterns. However, JSON schema code generation tools may struggle or not support these keywords. Therefore, these keywords should be used judiciously, and should not be used to extend `object` types.

For example:

```json
{
  "Shape": {
    "title": "Shape",
    "type": "object",
    "properties": {
      "sides": { "type": "integer"}
    }
  },
  "Square": {
    "title": "Square",
    "type": "object",
    "allOf": [{"$ref": "#/$defs/Shape"}],
    "properties": {
      "side_length": {"type": "integer"}
    }
  }
}
```

`allOf` is used in the `Square` type to extend the parent `Shape` type, such that `Square` has properties `sides` and `side_length`. Avoid this type of use.

Another example:

```json
{
  "AttributeNameValue": {
    "title": "AttributeNameValue",
    "type": "object",
    "properties": {
      "name": {
        "type": "string"
      },
      "value": {
        "oneOf": [
          {"type": "string"},
          {"type": "number"},
          {"type": "boolean"},
          {"type": "null"},
          {"type": "array", "items": {"type": "string"}},
          {"type": "array", "items": {"type": "boolean"}},
          {"type": "array", "items": {"type": "number"}}
        ]
      },
      "type": {
        "$ref": "#/$defs/AttributeType"
      }
    },
    "required": [
      "name", "value"
    ]
  },
  "AttributeType": {
    "type": ["string", "null"],
    "enum": [
      null,
      "string",
      "bool",
      "int",
      "double",
      "string_array",
      "bool_array",
      "int_array",
      "double_array"
    ]
  }
}
```

`oneOf` is used to specify that the `value` property matches the [Attribute AnyValue](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/common/README.md#anyvalue) definition, and is either a primitive or array of primitives. This type of use is acceptable but should be used judiciously.

### Array minItems

Because properties of type `array` are not candidates for [env var substitution], it typically does not make sense to allow the array to be empty. In some cases, an empty array likely corresponds to an accidental misconfiguration which should be detected and reported as an error. In other cases, an empty array is meaningless and the user is better off omitting the property altogether.

For these reasons, [`minItems`](https://json-schema.org/understanding-json-schema/reference/array#length) is typically set to `1`.

NOTE: there are some valid cases where an empty array is semantically meaningful, such as when setting `ExplicitBucketHistogram.boundaries`.

### Annotations - title and description

The JSON schema [`title` and `description` annotations](https://json-schema.org/understanding-json-schema/reference/annotations) are keywords that are not involved in validation. Instead, they act as a mechanism to help schemas be self-documenting, and may be used by code generation tools.

`description` must be included on all properties. [Schema validation](#schema-validation) project tooling enforces this.

`title` should be omitted. [Schema compilation](#json-schema-source-and-output) project tooling ensures consistent type titles by including `title` for the root `OpenTelemetryConfiguration` type, and letting the [$defs](https://json-schema.org/understanding-json-schema/structuring#defs) key be the title for all other type.

### Schemas and subschemas

In JSON Schema, a [schema](https://json-schema.org/learn/glossary#schema) is a document, and a [subschema](https://json-schema.org/learn/glossary#subschema) is contained in surrounding parent schema. Subschemas can be nested in various ways:

A property can directly describe a complex set of requirements including nested structures:

```json
{
  "properties": {
    "shape": {
      "type": "object",
      "properties": {
        "color": { "type": "string" },
        "sides": { "type": "int" }
      }
    }
  }
}
```

Or a property can reference a subschema residing in a schema document's [$defs](https://json-schema.org/understanding-json-schema/structuring#defs):

```json
{
  "properties": {
    "shape": {
      "$ref": "#/$defs/Shape"
    }
  },
  "$defs": {
    "Shape": {
      "type": "object",
      "properties": {
        "color": { "type": "string" },
        "sides": { "type": "int" }
      }
    }
  }
}
```

In order to promote stylistic consistency and allow for reuse of concepts, `object` and `enum` types should be defined either as a top level schema document or as a subschema in a schema document's `$defs`.

### SDK extension plugins

[SDK extension plugin interfaces](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk.md#sdk-extension-components) should be modeled consistently for improved user experience and to facilitate implementations supporting custom implementations via the [PluginComponentProvider](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk.md#plugincomponentprovider) mechanism.

The [SpanExporter](schema/tracer_provider.yaml) schema is typical:

```json
...
"SpanExporter": {
    "type": "object",
    "additionalProperties": {
        "type": ["object", "null"]
    },
    "minProperties": 1,
    "maxProperties": 1,
    "properties": {
        "otlp_http": { "$ref": "common.json#/$defs/OtlpHttpExporter" },
        // additional built-in exporters omitted for brevity
    }
},
```

Which results in YAML like:

```yaml
tracer_provider:
  processors:
    - batch:
        exporter:
          otlp_http: # set the span exporter to be the built-in OTLP http exporter
            endpoint: http://example/v1/traces
---
tracer_provider:
  processors:
    - batch:
        exporter:
          my_custom_exporter: # set the span exporter to be a custom exporter with name my_custom_exporter
            property: value
```

* The `SpanExporter` type requires exactly one property to be set (`"minProperties": 1`, `"maxProperties": 1`), and requires that property to have a value of type `object` or `null` (`"additionalProperties": {"type": ["object", "null"]}`).
* The property key refers to the `name` used to [register a PluginComponentProvider](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk.md#register-plugincomponentprovider).
* The property value is passed as configuration as `properties` when [PluginComponentProvider Create Component](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk.md#create-component) is called.
* `SpanExporter` has `properties` describing the names and schemas of built-in span exporters (i.e. those defined explicitly in the specification).

[Schema validation](#schema-validation) project tooling enforces that types labeled `isSdkExtensionPlugin: true` are modeled consistently as described above.

### Deprecating properties and types

Properties and types that are no longer recommended for use should be deprecated rather than removed. Per the [versioning policy](VERSIONING.md), no existing type or type property may be deleted in a `MINOR` version. Deprecated properties and types must therefore be kept until at least the next `MAJOR` version.

This guidance does not apply to [experimental features](VERSIONING.md#experimental-features), which are exempt from versioning policy guarantees and may be removed in `MINOR` versions without deprecation.

To deprecate a property or type:

1. Set [`deprecated: true`](https://json-schema.org/understanding-json-schema/reference/annotations) on the property or type in the YAML source.
2. Update the `description` to include a bold `**Deprecated**` notice that:
   * States the first `MINOR` version in which the deprecation appears and the earliest `MAJOR` version in which it may be removed (e.g. "as of v1.2.0, may be removed in v2.0.0").
   * Explains why the property or type is deprecated, including a link to the relevant specification change.
   * Advises that SDKs MAY continue to support the property for backwards compatibility and that new configurations SHOULD NOT use it.
3. Add a CHANGELOG entry.

For example, a deprecated property in YAML source:

```yaml
opencensus:
  $ref: "#/$defs/OpenCensusMetricProducer"
  deprecated: true
  description: |
    Configure metric producer to be opencensus.

    **Deprecated** as of v1.2.0, may be removed in v2.0.0. The OpenCensus
    compatibility specification it relies on was deprecated in
    https://github.com/open-telemetry/opentelemetry-specification/pull/5138.
    SDKs MAY continue to support this entry for backwards compatibility;
    new configurations SHOULD NOT use it.
  defaultBehavior: ignore
```

And a deprecated type:

```yaml
OpenCensusMetricProducer:
  type:
    - object
    - "null"
  additionalProperties: false
  deprecated: true
  description: |
    **Deprecated** as of v1.2.0, may be removed in v2.0.0. The OpenCensus
    compatibility specification it relies on was deprecated in
    https://github.com/open-telemetry/opentelemetry-specification/pull/5138.
    See also the
    [OpenCensus sunset announcement](https://opentelemetry.io/blog/2023/sunsetting-opencensus/).
```

## Project tooling

This repository has a variety of tooling assisting with the development of the JSON schema and associated artifacts.

Much of the project tooling is written in JavaScript and uses [Node](https://nodejs.org/) to run. Before making changes to the project:

* Install the latest LTS release of **[Node](https://nodejs.org/)**. For example, using **[nvm][]** under Linux run:

  ```bash
  nvm install --lts
  ```

* Install tooling packages:

  ```bash
  npm install
  ```
  
To run all project tooling targets:

```shell
# `all` is the default target and can be optionally omitted
make all
```

### JSON schema source and output

The JSON schema source is maintained as a set of YAML files in the [schema](schema) directory. All files except those starting with `meta_` are source schema files.

Maintaining the source in YAML instead of JSON makes it easier to maintain read and write multi-line property `description`s, which we lean on frequently to document complex property semantics.

It also allows us to maintain metadata that does not fit neatly into the JSON schema:

* `isSdkExtensionPlugin` (boolean): Types labeled as SDK extension plugins are called out in [documentation](#documentation-generation) and have a consistent schema.
* `defaultBehavior` (string): Describes the behavior when a property is omitted. If `nullBehavior` is not set, `defaultBehavior` also describes the behavior when a property is null. `defaultBehavior` is required for all non-required properties.
* `nullBehavior` (string): Describes the behavior when a property is `null`. This can optionally be set on non-required properties to differentiate behavior when a property is present but `null`, vs. omitted entirely. `nullBehavior` is required for all required properties that are nullable.
* `enumDescriptions` (map<string, string>): Contains descriptions for each value of an `enum` type. `enumDescriptions` must be present on all `enum` types, and each enum value must have a corresponding entry.
* `stability` (string): Set to `development` on a property or type that is under development. See [stability](#stability).
* `enumStability` (map<string, string>): Maps a value of an `enum` type to `development` when that value is under development. See [stability](#stability).

JSON schema source files are compiled into two JSON schema output files, [opentelemetry_configuration.json](opentelemetry_configuration.json) and [opentelemetry_configuration_development.json](opentelemetry_configuration_development.json), using:

```shell
make compile-schema
```

Each output file is self contained, so tooling does not have to resolve external `$ref`s.

Each output file has property `description` fields which are enriched with additional information from the JSON schema which can be leveraged by code generation tooling for improved documentation.

The `compile-schema` target performs [schema validation](#schema-validation), failing with descriptive error messages if violations are found. 

It's important to run `compile-schema` before committing changes to the schema as uncommitted changes will cause the build to fail. The default `make` target will run `compile-schema` automatically.

### Schema validation

Before compiling the schema, the `compile-schema` target performs a variety of validation checks to help ensure schema consistency and quality:

* Validate all properties have a [`description`](#annotations---title-and-description).
* Validate [property names and enum values](#property-name-and-enum-value-character-set) and [type names](#type-name-case) are valid identifiers.
* Validate all enum types have a `enumDescription` (see above) and all enum values have a corresponding entry.
* Validate all types labeled `isSdkExtensionPlugin: true` are modeled consistently.
* Validate every `stability` annotation is `stable` or `development`, and every `enumStability` entry names a value of its `enum` type.
* Validate there are [no subschemas](#schemas-and-subschemas) (i.e. all types are defined at the top level of in `$defs`).
* Validate `defaultBehavior` and `nullBehavior` are used correctly:
  * All non-required properties must have a `defaultBehavior`.
  * All required properties must have a `nullBehavior` if they are nullable.

### Language implementation status tracking

The `meta_schema_language_{language}.yaml` files in [schema](schema) track the language implementation status for a particular language.

`meta_schema_language_{language}.yaml` file content looks like:

```yaml
latestSupportedFileFormat: 1.0.0-rc.1
typeSupportStatuses:
  - type: Base2ExponentialBucketHistogramAggregation
    status: supported # the support status, see below for allowed enum values
    # notes: Uncomment to include optional additional notes on the implementation.
    propertyOverrides:
      - property: record_min_max
        status: ignored
  # other types omitted for brevity
 ```

Notes:

* `.latestSupportedFileFormat` (string): The latest version of `opentelemetry-configuration` supported by the `{language}`
* `.typeSupportStatuses` ([]object): An array with entries for each type in the JSON schema.
    * `.typeSupportStatuses[].type` (string): The name of the JSON schema type. **Maintained automatically by build tooling.**
    * `.typeSupportStatuses[].status` (enum): Captures the support status of the type and all properties except overrides in `.typeSupportStatuses[].propertyOverrides`. See enum options below.
    * `.typeSupportStatuses[].notes` (string): Contains optional additional notes on the implementation.
    * `.typeSupportStatuses[].propertyOverrides` ([]object): An array of properties which have different support statuses than the overall type as recorded in `.typeSupportStatuses[].status`. Omitted for enum types.
        * `.typeSupportStatuses[].propertyOverrides[].property` (string): The name of the property whose support status is overridden.
        * `.typeSupportStatuses[].propertyOverrides[].status` (string): The overridden support status. See enum options below.
    * `.typeSupportStatuses[].enumOverrides` ([]object): An array of enum values which have different support statuses than the overall type as recorded in `.typeSupportStatuses[].status`. Omitted for non-enum types.
        * `.typeSupportStatuses[].enumOverrides[].enumValue` (string): The name of the enum value whose support status is overridden.
        * `.typeSupportStatuses[].enumOverrides[].status` (enum): The overridden support status. See enum options below.
* Status enum options, applicable to `.typeSupportStatuses[].status`, `.typeSupportStatuses[].propertyOverrides[].status`:
    * `unknown`: Language maintainer has not yet recorded a status.
    * `supported`: The type / property is supported by the language implementation.
    * `not_implemented`: The type / property is not parsed / recognized by the language implementation because the concept is not yet implemented but should be eventually.
    * `not_applicable`: The type / property is not parsed / recognized by the language implementation because the concept is not applicable. E.g. C++ specific instrumentation for Java.
    * `ignored`: The type / property is not parsed / recognized by the language implementation despite the concept being available in the language's programmatic configuration API.


Tooling ensures that the contents of these files are consistent with the contents of the JSON schema:

```shell
make fix-language-implementations
```

The `fix-language-implementations` target synchronizes the contents of these files as follows:

* If a language implementation is known (i.e. defined in constant array `KNOWN_LANGUAGES` in [language-implementations.js](scripts/language-implementations.js)) but does not have a `meta_schema_language_{language}.yaml` file, add it.
* If a `meta_schema_language_{language}.yaml` exists for a language not in `KNOWN_LANGUAGES`, delete it.
* For each language implementation file:
    * If a type exists in the JSON schema and not in the language implementation file, add it.
    * If a type exists in the language implementation file and not in the JSON schema, delete it.
    * For each property in a type's `propertyOverrides`, if the property does not exist in the JSON schema, delete it.
    * For each property in a type's `enumOverrides`, if the value does not exist in the JSON schema, delete it.

When this target adds new entries to `meta_schema_language_{langauage}.yaml`, they are stubbed out with `TODO` placeholders. Contributors adding new schema types and properties should update these with sensible values.

It's important to run `fix-language-implementations` before committing changes to the schema as uncommitted changes will cause the build to fail. The default `make` target will run `fix-language-implementations` automatically.

### Snippets

[snippets](snippets) contains small targeted configuration files illustrating different scenarios. These are used to supplement documentation and as a library of valid configuration files which implementations can use in testing.

Each snippet file name follows the pattern: `<JsonSchemaType>_<snake_case_description>.yaml`:

* `<JsonSchemaType>`: Refers to the name of a JSON schema type as referenced in the [schema types reference](https://opentelemetry.io/docs/specs/otel-config/types/).
* `<snake_case_description>`: A short description of what the snippet demonstrates, in lower snake case.
* File content must validate against the top level `OpenTelemetryConfiguration` type.
* File content must contain `# SNIPPET_START`, which marks the start of the relevant portion of the snippet. The content which follows is validated against the `<JsonSchemaType>` type in the file name. NOTE: The same number of whitespace characters proceeding `# SNIPPET_START` are stripped from later lines before validation.

For example, the content for snippet file `OtlpHttpMetricExporter_use_base2_exponential_histogram` looks like:

```shell
file_format: "1.0-rc.2"

meter_provider:
  readers:
    - periodic:
        exporter:
          otlp_http:
            # SNIPPET_START
            endpoint: http://localhost:4317
            default_histogram_aggregation: base2_exponential_bucket_histogram
```

Notes:

* The snippet has `<JsonSchemaType>` of `OtlpHttpMetricExporter` and `<snake_case_description>` of `use_base2_exponential_histogram`, or "use base2 exponential histogram" in plain english.
* The portion after `# SNIPPET_START` is validated against the `OtlpHttpMetricExporter` type:
   
```yaml
endpoint: http://localhost:4317
default_histogram_aggregation: base2_exponential_bucket_histogram
```

To validate all snippets:

```shell
make validate-snippets
```

### Documentation generation

[language-support-status.md](language-support-status.md) contains generated markdown summarizing [language implementation status](#language-implementation-status-tracking) in an easy to consume format.

The human-friendly schema explorer (types, properties, and constraints) is rendered from the schema at [opentelemetry.io/docs/specs/otel-config/types](https://opentelemetry.io/docs/specs/otel-config/types/).

To generate:

```shell
make generate-markdown
```

It's important to run `generate-markdown` before committing changes to the schema as uncommitted changes will cause the build to fail. The default `make` target will run `generate-markdown` automatically.

### Example validation

To validate [starter template examples](README.md#starter-templates) against the JSON schema:

```shell
make validate-examples
```

Failures in the `validate-examples` target will cause the build to fail. The default `make` target will run `validate-examples` automatically.

## Pull requests

A PR is ready to merge when:

* It has at least 1 approval from [codeowners](.github/CODEOWNERS) (TODO: bump to 2 when we have more codeowners)
* There is no `request changes` from the [codeowners](.github/CODEOWNERS)
* If a change to the schema, at least one [example](examples/) is updated to illustrate change
* All required status checks pass
* Has been tagged with any applicable [labels](#labels)

### Labels

* [`breaking`](https://github.com/open-telemetry/opentelemetry-configuration/pulls?q=is%3Apr+label%3Abreaking+): applied to PRs that qualify as breaking changes according to the [versioning policy](VERSIONING.md), including breaking changes to [experimental features](VERSIONING.md#experimental-features) which are allowed in minor versions.

[env var substitution]: https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/data-model.md#environment-variable-substitution
[nvm]: https://github.com/nvm-sh/nvm/blob/master/README.md#installing-and-updating
