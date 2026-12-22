# Versioning

This document describes the versioning policy for this repository.

**NOTICE**: The versioning policy is applicable after this repository publishes a stable release (1.0.0). Currently, this repository is experimental and makes no stability guarantees.

This repository strictly follows [Semantic Versioning 2.0.0](https://semver.org/). This means that all releases have a version following the format `MAJOR.MINOR.PATCH`.

Versioning policy consists of the following sections:

* [Objectives](#objective): Overview of the motivation behind versioning.
* [Guarantees and allowed changes](#guarantees-and-allowed-changes): Specific details on allowed and disallowed changes within the versioning policy.
* [Applicability](#applicability): Limits of the versioning policy, including experimental features and extension points.
* [File format](#file-format): The `file_format` property and implementation behavior when schema versions are not aligned.

## Objective

The objective of the versioning policy is to protect users from breaking changes. That is, users providing configuration conforming to a particular stable `MAJOR` version of the schema expect to reliably upgrade `MINOR` and `PATCH` versions without risk that their configuration becomes invalid, or that the interpretation changes.

Similarly, language implementations are expected to provide [in-memory configuration model](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk.md#in-memory-configuration-model) representations, which have their own versioning policy as defined by respective language SIGs, and which users expect to reliably upgrade. The versioning policy informs maintainers on the types of changes they need to consider when creating these representations, which may be produced "by hand" or with code generation logic. **NOTE**: There is _no_ guarantee that the output of off-the-shelf code generation tools will be stable when allowed changes are made.

All schema changes are considered through the lens of maintaining this objective.

## Guarantees and allowed changes

The following guarantees apply to `MINOR` version changes. There are no guarantees for `MAJOR` version changes.

A type is the JSON schema analog to a [protobuf message](https://protobuf.dev/programming-guides/proto3/#simple). Types have a [type](https://json-schema.org/understanding-json-schema/reference/type) of `object`, and use various keywords to describe their properties and conditions which constitute valid data.

Stable types provide the following guarantees. All types except those excluded in [applicability](#applicability) are considered stable after a 1.0.0 release.

* Type property names will not change.
* The `type` of properties will not change, except the allowed addition of `null`.
* Type [title][annotation] will not change.
* Types will not change to make validation more strict. Changes may occur if they make validation less strict. This applies to the following keywords. Examples are given, but they are not exhaustive.
    * [minLength, maxLength](https://json-schema.org/understanding-json-schema/reference/string): `minLength` will not increase and `maxLength` will not decrease.
    * [pattern](https://json-schema.org/understanding-json-schema/reference/string#regexp): will not become stricter.
    * [format](https://json-schema.org/understanding-json-schema/reference/type#built-in-formats): will not change.
    * [multipleOf](https://json-schema.org/understanding-json-schema/reference/numeric#multiples): will not change.
    * [minimum, exclusiveMinimum, maximum, exclusiveMaximum](https://json-schema.org/understanding-json-schema/reference/numeric#range): `minimum`, `exclusiveMinimum` will not increase; `maximum`, `exclusiveMaximum` will not decrease.
    * [patternProperties](https://json-schema.org/understanding-json-schema/reference/object#patternProperties): will not expand scope to restrict additional properties.
    * [additionalProperties](https://json-schema.org/understanding-json-schema/reference/object#additionalproperties): will not go from `true` to `false`.
    * [propertyNames](https://json-schema.org/understanding-json-schema/reference/object#propertyNames): will not become stricter, except that the stable schema may add a built-in component under development to the names it rejects at an [extension point](#extension-points).
    * [minProperties, maxProperties](https://json-schema.org/understanding-json-schema/reference/object#size): `minProperties` will not increase, `maxProperties` will not decrease.
    * [required](https://json-schema.org/understanding-json-schema/reference/object#required): will not add additional entries.
    * [contains, minContains, maxContains](https://json-schema.org/understanding-json-schema/reference/array#contains): will not become stricter. `minContains` will not increase; `maxContains` will not decrease.
    * [minItems, maxItems](https://json-schema.org/understanding-json-schema/reference/array#length): `minItems` will not increase, `maxItems` will not decrease.
    * [uniqueItems](https://json-schema.org/understanding-json-schema/reference/array#uniqueItems): will not go from `false` to `true`.
    * [enum](https://json-schema.org/understanding-json-schema/reference/enum): will not remove stable values.
    * [const](https://json-schema.org/understanding-json-schema/reference/const): will not change.
    * [isSdkExtensionPlugin](CONTRIBUTING.md#json-schema-source-and-output): will not change.
* No existing type will be deleted.
* No type property will be deleted.

The following additive changes are allowed:

* Adding new properties to existing types.
* Adding new types.
* Changes that make property validation less strict. See above for examples.
* Removing a property from `required`.
* Modifying `description` [annotation][], as long as the updated semantics do not break users. **[1]**
* Modifying [`defaultBehavior`](CONTRIBUTING.md#json-schema-source-and-output), as long as the updated semantics do not break users. **[1]**
* Modifying [`nullBehavior`](CONTRIBUTING.md#json-schema-source-and-output), as long as the updated semantics do not break users. **[1]**
* Modifying [`enumDescriptions`](CONTRIBUTING.md#json-schema-source-and-output), as long as the updated semantics do not break users. **[1]**
* Adding, removing, or modifying `deprecated` [annotation][].

**[1]**: `desciption`, `defaultBehavior`, `nullBehavior`, and `enumDescriptions` each play in describing property semantics, important for both users and language implementation maintainers. These fields are written in plain english, and therefore it's not possible to have a rigid policy around what changes are allowed. Instead, we follow the principle: don't break users. What constitutes a breaking change will be decided on a case-by-case basis and is left to the judgment of project maintainers.

## Applicability

The versioning policy guarantees do not apply to [experimental features](#experimental-features) and [extension points](#extension-points).

### Experimental features

Sometimes we need to experiment with new types, properties, and enum values, e.g. when evaluating the configuration experience for experimental features in [opentelemetry-specification](https://github.com/open-telemetry/opentelemetry-specification).

The stability of a property, an enum value or a type is recorded in the source schema as an annotation beside it, and never in its name. A property carries `stability: development`, one value of an enum is recorded in the `enumStability` map of that enum, and a type carries `stability: development` too. A node marked this way, and everything nested within it, is exempt from versioning policy guarantees and is subject to breaking changes in minor versions.

A name is therefore an identifier and nothing else, and a property keeps the same name when it stabilizes. Nothing in a config file has to be rewritten on the day a property becomes stable, and no SDK has to accept two spellings of one property.

Two schemas are compiled from that one source:

* `opentelemetry_configuration.json` holds nothing that is under development, except a deprecated `<name>/development` alias for each property and enum value listed in `scripts/util.js`. For the time being these aliases keep config files written for 1.0 to 1.2 working, and each one is dropped when its property or value becomes stable.
* `opentelemetry_configuration_development.json` holds everything, and keeps the annotations so that a reader of the schema can still tell which parts are under development.

A config file selects one with the `stability` property. A file that omits it, which is every file written so far, is read with the stable schema and may use stable properties only. A file that declares `stability: development` is read with the development schema and may also use properties that are under development. Declaring it is the only way to reach them, so nobody adopts an unstable property without saying so.

The word `stability` therefore appears in two positions, which are one concept at two levels. Beside a node in the source schema it is an annotation recording the stability of that node. At the root of a config file it is a property recording which stability of the schema that file is written against. Both appear in `opentelemetry_configuration_development.json`: a node under development carries a `stability` keyword, and the root declares a `stability` property. Nothing is ambiguous, because JSON Schema reads one as a keyword on a schema object and the other as an entry in `properties`.

At an [extension point](#extension-points) the stable schema rejects every component it knows to be under development, by listing those names in a `propertyNames` constraint. It cannot say anything about a property name it has never heard of, so an SDK plugin is accepted there whatever its stability.

Maintainers are not obligated to implement support for properties and types that are under development. When they do, they are not obligated to maintain any versioning policy guarantees.

End users should be cautious of adopting them, since in doing so they are subject to breaking changes in `MINOR` versions.

### Extension points

The schema contains types that are designed for extension, as indicated by the presence of `"additionalProperties": true`. For example, [plugin component provider](https://github.com/open-telemetry/opentelemetry-specification/blob/main/specification/configuration/sdk.md#register-plugincomponentprovider) provides mechanisms for referencing custom SDK extension components like exporters, processors, samplers, etc. The versioning policy guarantees surrounding properties not explicitly defined in this repository are out of scope. Users should consult documentation for the components interpreting these additional properties and decide if their versioning policy is sufficient for adoption.

## File format

The top level `.file_format` property is special in that it conveys the version of the schema a user's configuration conforms to. Implementations also target a particular version of the schema, which may or may not align with the version specified by the user.

Given the [guarantees and allowed changes](#guarantees-and-allowed-changes), implementations may encounter the following scenarios:

* The `file_format` `MAJOR` version aligns with the implementation `MAJOR` version, AND:
    * The `file_format` `MINOR` version is less than or equal to the implementation `MINOR` version: This is ideal, with versions maximally aligned. Despite this, an implementation might not support every property and type of its target version.
    * The `file_format` `MINOR` version is greater than the implementation `MINOR` version: The implementation should detect and emit a warning since there may be configuration features the user specifies that the implementation does not understand. However, this is acceptable in many cases, and not terribly different from the ideal path where an implementation also might not support every configuration feature.
* The `file_format` `MAJOR` version does not align with the implementation `MAJOR` version. The implementation should produce an error, since there may be breaking changes in the properties and semantics on how they are interpreted. Implementations may choose to temporarily support multiple major version to accommodate transitioning users.
