import fs from 'fs';
import {
    developmentSchemaPath,
    stabilityDevelopment,
    enumStabilityKey,
    legacyAliasEnumValues,
    legacyAliasProperties,
    legacySuffix,
    rootTypeName,
    schemaPath,
    stabilityKey,
    stabilityValues
} from "./util.js";

const legacyAliasPropertySet = new Set(legacyAliasProperties);
const legacyAliasEnumValueSet = new Set(legacyAliasEnumValues);
import {readSourceTypesByType} from "./source-schema.js";

// See the schema modeling rules in CONTRIBUTING.md. A name is an identifier and
// nothing else: the stability of a node is recorded in its stability annotation.
const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const pascalCaseTypeName = /^[A-Z][A-Za-z0-9]*$/;

// Read source schema
const sourceTypes = Object.values(readSourceTypesByType());

// Validate source types and exit early if there are any errors
const messages = [];
sourceTypes.forEach(sourceSchemaType => {
    allPropertiesShouldHaveDescriptions(sourceSchemaType, messages);
    allEnumValuesShouldHaveDescriptions(sourceSchemaType, messages);
    sdkExtensionPluginSchema(sourceSchemaType, messages);
    noSubschemas(sourceSchemaType, messages);
    optionalPropertiesHaveDefaultBehavior(sourceSchemaType, messages);
    namesShouldBeValidIdentifiers(sourceSchemaType, messages);
    typeNamesShouldBePascalCase(sourceSchemaType, messages);
    stabilityAnnotationsShouldBeValid(sourceSchemaType, messages);
});
if (messages.length > 0) {
    messages.forEach(message => console.log(message));
    process.exit(1);
}

// If we make it here, source schema is valid.

// One source schema, two compiled schemas. The stable one holds nothing that is
// under development. The development one holds everything, and keeps the
// annotation so that a reader can still tell which parts are under development.
sourceTypes.sort((a, b) => a.type.localeCompare(b.type));

fs.writeFileSync(schemaPath, JSON.stringify(compile(sourceTypes, false), null, 2));
fs.writeFileSync(developmentSchemaPath, JSON.stringify(compile(sourceTypes, true), null, 2));

// Helper functions

function compile(sourceTypes, includeDevelopment) {
    const includedTypes = sourceTypes.filter(sourceSchemaType => includeDevelopment || !sourceSchemaType.isDevelopment());

    const unsorted = {};
    includedTypes.filter(sourceSchemaType => sourceSchemaType.type !== rootTypeName)
        .forEach(sourceSchemaType => {
            unsorted[sourceSchemaType.type] = prepareSchemaForOutput(sourceSchemaType, sourceTypes, includeDevelopment);
        });
    if (!includeDevelopment) {
        legacyReachableTypes(sourceTypes)
            .filter(sourceSchemaType => sourceSchemaType.type !== rootTypeName)
            .forEach(sourceSchemaType => {
                unsorted[sourceSchemaType.type] = prepareLegacySchemaForOutput(sourceSchemaType, sourceTypes);
            });
    }

    const defs = {};
    Object.keys(unsorted).sort((a, b) => a.localeCompare(b)).forEach(type => {
        defs[type] = unsorted[type];
    });

    const rootType = includedTypes.find(sourceSchemaType => sourceSchemaType.type === rootTypeName);
    if (!rootType) {
        throw new Error(`Root type ${rootTypeName} not found in source schema.`);
    }

    return {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": rootTypeName,
        ...prepareSchemaForOutput(rootType, sourceTypes, includeDevelopment),
        "$defs": defs
    };
}

function legacyReachableTypes(sourceTypes) {
    const byName = new Map(sourceTypes.map(sourceSchemaType => [sourceSchemaType.type, sourceSchemaType]));
    const pending = [];
    const reached = new Set();

    const collectRefs = (node, out) => {
        if (node === null || typeof node !== 'object') {
            return out;
        }
        if (Array.isArray(node)) {
            node.forEach(item => collectRefs(item, out));
            return out;
        }
        Object.entries(node).forEach(([key, value]) => {
            if (key === '$ref' && typeof value === 'string') {
                const marker = '#/$defs/';
                const at = value.indexOf(marker);
                if (at >= 0) {
                    out.push(value.substring(at + marker.length));
                }
                return;
            }
            collectRefs(value, out);
        });
        return out;
    };

    sourceTypes.forEach(sourceSchemaType => {
        sourceSchemaType.properties
            .filter(property => property.isDevelopment
                && legacyAliasPropertySet.has(`${sourceSchemaType.type}.${property.property}`))
            .forEach(property => collectRefs(property.schema, pending));
    });

    while (pending.length > 0) {
        const type = pending.shift();
        const target = byName.get(type);
        if (!target || reached.has(type) || !target.isDevelopment()) {
            continue;
        }
        reached.add(type);
        const {properties, ...rest} = target.schema;
        collectRefs(rest, pending);
        target.properties
            .filter(property => !property.isDevelopment
                || legacyAliasPropertySet.has(`${target.type}.${property.property}`))
            .forEach(property => collectRefs(property.schema, pending));
    }

    return [...reached].map(type => byName.get(type));
}

function prepareLegacySchemaForOutput(sourceSchemaType, sourceTypes) {
    const schema = JSON.parse(JSON.stringify(sourceSchemaType.schema));

    delete schema['$defs'];

    stripMetadata(schema, false);
    replaceCrossFileRefs(schema);
    enrichDescriptions(sourceSchemaType, schema, sourceTypes, true);
    addLegacyAliases(sourceSchemaType, schema);
    removeDevelopmentNodes(sourceSchemaType, schema);
    schema['deprecated'] = true;

    return schema;
}

function prepareSchemaForOutput(sourceSchemaType, sourceTypes, includeDevelopment) {
    const schema = JSON.parse(JSON.stringify(sourceSchemaType.schema));

    delete schema['$defs'];

    stripMetadata(schema, includeDevelopment);
    replaceCrossFileRefs(schema);
    enrichDescriptions(sourceSchemaType, schema, sourceTypes, includeDevelopment);
    addLegacyAliases(sourceSchemaType, schema);
    if (!includeDevelopment) {
        removeDevelopmentNodes(sourceSchemaType, schema);
    }
    if (includeDevelopment && sourceSchemaType.isDevelopment()) {
        // A type annotated on a cross file stub loses the annotation when the
        // stub is replaced, so state it on the way out.
        schema[stabilityKey] = stabilityDevelopment;
    }

    return schema;
}

function removeDevelopmentNodes(sourceSchemaType, schema) {
    const removedProperties = [];
    sourceSchemaType.properties
        .filter(property => property.isDevelopment)
        .forEach(property => {
            delete schema.properties[property.property];
            removedProperties.push(property.property);
            const required = schema['required'];
            if (required) {
                schema['required'] = required.filter(name => name !== property.property);
            }
        });

    if (removedProperties.length > 0 && schema['additionalProperties'] !== false) {
        schema['propertyNames'] = {not: {enum: removedProperties.sort()}};
    }

    if (sourceSchemaType.isEnumType()) {
        schema['enum'] = schema['enum'].filter(enumValue => !sourceSchemaType.isDevelopmentEnumValue(enumValue));
    }
}

function addLegacyAliases(sourceSchemaType, schema) {
    sourceSchemaType.properties
        .filter(property => property.isDevelopment
            && legacyAliasPropertySet.has(`${sourceSchemaType.type}.${property.property}`))
        .forEach(property => {
            const alias = JSON.parse(JSON.stringify(schema.properties[property.property]));
            alias['description'] = maybeAddLineBreak(alias['description'])
                + `Deprecated: renamed to \`${property.property}\`.\n`;
            alias['deprecated'] = true;
            schema.properties[`${property.property}${legacySuffix}`] = alias;
        });

    if (!sourceSchemaType.isEnumType()) {
        return;
    }
    const legacyValues = sourceSchemaType.enumValues
        .filter(enumValue => sourceSchemaType.isDevelopmentEnumValue(enumValue)
            && legacyAliasEnumValueSet.has(`${sourceSchemaType.type}.${enumValue}`))
        .map(enumValue => `${enumValue}${legacySuffix}`);
    if (legacyValues.length > 0) {
        schema['enum'] = schema['enum'].concat(legacyValues);
    }
}

function stripMetadata(schema, includeDevelopment) {
    delete schema['enumDescriptions'];
    delete schema['isSdkExtensionPlugin'];
    if (!includeDevelopment) {
        delete schema[stabilityKey];
        delete schema[enumStabilityKey];
    }

    const properties = schema.properties;
    if (!properties) {
        return;
    }
    Object.values(properties).forEach(propertySchema => {
        delete propertySchema['defaultBehavior'];
        delete propertySchema['nullBehavior'];
        if (!includeDevelopment) {
            delete propertySchema[stabilityKey];
        }
    });
}

function replaceCrossFileRefs(schema) {
    const properties = schema.properties;
    if (!properties) {
        return;
    }
    Object.values(properties).forEach(propertySchema => {
        const ref = propertySchema['$ref'];
        if (ref) {
            propertySchema['$ref'] = ref.substring(ref.indexOf('#'));
        }
        const items = propertySchema['items'];
        if (items) {
            const itemsRef = items['$ref'];
            if (itemsRef) {
                items['$ref'] = itemsRef.substring(itemsRef.indexOf('#'));
            }
        }
    });
}

function enrichDescriptions(sourceSchemaType, schema, sourceTypes, includeDevelopment) {
    const properties = schema.properties;
    if (!properties) {
        return;
    }
    Object.entries(properties).forEach(([propertyKey, propertySchema]) => {
        const sourceProperty = sourceSchemaType.properties.find(property => property.property === propertyKey);
        let description = propertySchema['description'];

        // Add enum value descriptions if property is an enum type
        const enumSourceType = sourceProperty.types.map(type => sourceTypes.find(sourceType => sourceType.type === type)).find(sourceType => sourceType && sourceType.isEnumType());
        if (enumSourceType) {
            description = maybeAddLineBreak(description);
            description += 'Values include:\n';
            enumSourceType.sortedEnumValues()
                .filter(enumValue => includeDevelopment || !enumSourceType.isDevelopmentEnumValue(enumValue))
                .forEach(enumValue => {
                const enumDescription = enumSourceType.schema['enumDescriptions'][enumValue];
                description += `* ${enumValue}: ${enumDescription}\n`;
            });
        }

        // Add default and null behavior
        description = maybeAddLineBreak(description)
        description += sourceProperty.formatDefaultAndNullBehavior();
        if (!description.endsWith('\n')) {
            description += '\n';
        }
        propertySchema['description'] = description;
    });
}

function maybeAddLineBreak(str) {
    if (!str.endsWith('\n')) {
        return str + '\n';
    }
    return str;
}

// Validation functions

function allPropertiesShouldHaveDescriptions(sourceSchemaType, messages) {
    sourceSchemaType.properties.forEach(property => {
        if (!property.schema.description) {
            messages.push(`Please add 'description' to ${sourceSchemaType.type}.${property.property}.`);
        }
    });
}

function allEnumValuesShouldHaveDescriptions(sourceSchemaType, messages) {
    if (!sourceSchemaType.isEnumType()) {
        return;
    }
    const enumDescriptions = sourceSchemaType.schema['enumDescriptions'];
    if (!enumDescriptions) {
        messages.push(`Please add 'enumDescriptions' to ${sourceSchemaType.type}.`);
        return;
    }
    sourceSchemaType.enumValues.forEach(enumValue => {
        if (!enumDescriptions[enumValue]) {
            messages.push(`Please add entry for ${enumValue} to 'enumDescriptions' for ${sourceSchemaType.type}.`);
        }
    });
    Object.keys(enumDescriptions).forEach(enumValue => {
        if (!sourceSchemaType.enumValues.includes(enumValue)) {
            messages.push(`Please remove entry for ${enumValue} from 'enumDescriptions' for ${sourceSchemaType.type}.`);
        }
    });
}

function sdkExtensionPluginSchema(sourceSchemaType, messages) {
    const sdkExtensionPluginAdditionalProperties = JSON.stringify({"type": ["object", "null"]});

    const schema = sourceSchemaType.schema;
    if (!schema['isSdkExtensionPlugin']) {
        return;
    }
    const type = schema['type'];
    if (type !== 'object') {
        messages.push(`Please set 'type' to 'object' for ${sourceSchemaType.type}.`);
    }
    const additionalProperties = schema['additionalProperties'];
    if (JSON.stringify(additionalProperties) !== sdkExtensionPluginAdditionalProperties) {
        messages.push(`Please set 'additionalProperties' to ${sdkExtensionPluginAdditionalProperties} for ${sourceSchemaType.type}.`);
    }
    const minProperties = schema['minProperties'];
    if (minProperties !== 1) {
        messages.push(`Please set 'minProperties' to 1 for ${sourceSchemaType.type}.`);
    }
    const maxProperties = schema['maxProperties'];
    if (maxProperties !== 1) {
        messages.push(`Please set 'maxProperties' to 1 for ${sourceSchemaType.type}.`);
    }
}

function noSubschemas(sourceSchemaType, messages) {
    if (sourceSchemaType.isEnumType()) {
        return;
    }
    sourceSchemaType.properties.forEach(property => {
        property.types.forEach(type => {
            if (type === 'object') {
                messages.push(`Please move subschema for ${sourceSchemaType.type}.${property.property} to top level type in $defs.`)
            }
        });
    });
}

function namesShouldBeValidIdentifiers(sourceSchemaType, messages) {
    const isValidName = name => identifier.test(name);
    sourceSchemaType.properties.forEach(property => {
        if (!isValidName(property.property)) {
            messages.push(`Property name '${property.property}' in ${sourceSchemaType.type} must match ${identifier}. Record stability in '${stabilityKey}', not in the name.`);
        }
    });
    (sourceSchemaType.enumValues || []).forEach(enumValue => {
        if (typeof enumValue === 'string' && !isValidName(enumValue)) {
            messages.push(`Enum value '${enumValue}' in ${sourceSchemaType.type} must match ${identifier}. Record stability in '${enumStabilityKey}', not in the name.`);
        }
    });
}

function stabilityAnnotationsShouldBeValid(sourceSchemaType, messages) {
    const reportInvalidStability = (stability, location) => {
        if (stability !== undefined && !stabilityValues.includes(stability)) {
            messages.push(`'${stabilityKey}' of ${location} must be one of ${stabilityValues.join(', ')}, found '${stability}'.`);
        }
    };

    reportInvalidStability(sourceSchemaType.stability, sourceSchemaType.type);
    sourceSchemaType.properties.forEach(property => {
        reportInvalidStability(property.schema[stabilityKey], `${sourceSchemaType.type}.${property.property}`);
    });

    const enumStability = sourceSchemaType.schema[enumStabilityKey];
    if (!enumStability) {
        return;
    }
    if (!sourceSchemaType.isEnumType()) {
        messages.push(`Please remove '${enumStabilityKey}' from ${sourceSchemaType.type}, which is not an enum type.`);
        return;
    }
    Object.entries(enumStability).forEach(([enumValue, stability]) => {
        if (!sourceSchemaType.enumValues.includes(enumValue)) {
            messages.push(`Please remove entry for ${enumValue} from '${enumStabilityKey}' for ${sourceSchemaType.type}.`);
        }
        reportInvalidStability(stability, `${sourceSchemaType.type}.${enumValue}`);
    });
}

function typeNamesShouldBePascalCase(sourceSchemaType, messages) {
    if (!pascalCaseTypeName.test(sourceSchemaType.type)) {
        messages.push(`Type name '${sourceSchemaType.type}' must match ${pascalCaseTypeName} (PascalCase)`);
    }
}

function optionalPropertiesHaveDefaultBehavior(sourceSchemaType, messages) {
    if (sourceSchemaType.isEnumType()) {
        return;
    }
    const required = sourceSchemaType.schema['required'] || [];
    // Checks for optional properties
    sourceSchemaType.properties
        .filter(property => !required.includes(property.property) && !property.schema['defaultBehavior'])
        .forEach(property => {
            messages.push(`Please add 'defaultBehavior' to optional property ${sourceSchemaType.type}.${property.property}.`);
        });
    // Checks for required properties
    sourceSchemaType.properties
        .filter(property => required.includes(property.property))
        .forEach(property => {
            if (property.schema['defaultBehavior']) {
                messages.push(`Please remove 'defaultBehavior' from required property ${sourceSchemaType.type}.${property.property}.`);
            }
            if (property.isNullable && !property.schema['nullBehavior']) {
                messages.push(`Please add 'nullBehavior' to required nullable property ${sourceSchemaType.type}.${property.property}.`);
            }
            if (!property.isNullable && property.schema['nullBehavior']) {
                messages.push(`Please remove 'nullBehavior' from required property ${sourceSchemaType.type}.${property.property}.`);
            }
        });
}
